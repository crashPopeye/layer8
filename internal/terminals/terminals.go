// Package terminals runs shells on pseudo-terminals the daemon owns and streams them to the window over WebSocket.
package terminals

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"syscall"

	"github.com/coder/websocket"
	"github.com/creack/pty"
	"github.com/google/uuid"

	"github.com/crashPopeye/layer8/internal/tree"
)

// Scrollback is how much recent output a terminal keeps to replay when the window reattaches.
const Scrollback = 256 << 10

// Options configures Register.
type Options struct {
	// Publish sends a live event to the window; nil drops them.
	Publish func(name string, data any)
}

// Service owns the terminal kind and the processes behind it.
type Service struct {
	tree *tree.Tree
	o    Options

	mu    sync.Mutex
	terms map[string]*term
	order []string
}

type term struct {
	id, title, dir string
	task           tree.Addr
	pty            *os.File
	cmd            *exec.Cmd

	mu     sync.Mutex
	out    []byte
	subs   map[chan []byte]struct{}
	exited bool
	code   int
}

func addr(id string) tree.Addr { return tree.Addr("terminal:" + id) }

// Register adds the terminal kind, terminals as task children, and the task action open-terminal.
func Register(t *tree.Tree, o Options) *Service {
	if o.Publish == nil {
		o.Publish = func(string, any) {}
	}
	s := &Service{tree: t, o: o, terms: map[string]*term{}}
	t.Register(tree.Kind{
		Name: "terminal",
		Get:  s.get,
		Actions: []tree.Action{
			{Name: "close", Help: "End the terminal and the processes running in it", Run: s.closeAction},
		},
	})
	t.Extend("task", tree.Action{
		Name: "open-terminal", Help: "Open a shell in the task's worktree inside layer8", Run: s.openTask,
		When: func(n tree.Node) bool { return n.Fields["status"] == "active" || n.Fields["status"] == "done" },
	})
	t.AddChildren("task", s.children)
	t.Wrap("task", "remove", s.closeFirst)
	return s
}

// Shell returns the user's login shell command, running script when one is given.
// The script runs in an interactive shell too: PATH is often set in ~/.zshrc, which only an interactive shell reads.
func Shell(script string) []string {
	sh := cmp.Or(os.Getenv("SHELL"), "/bin/zsh")
	if script == "" {
		return []string{sh, "-l"}
	}
	return []string{sh, "-ilc", script}
}

// locale returns LANG=en_US.UTF-8 when the environment sets no locale, so shells measure UTF-8 glyphs correctly.
func locale() []string {
	if os.Getenv("LANG") != "" || os.Getenv("LC_ALL") != "" || os.Getenv("LC_CTYPE") != "" {
		return nil
	}
	return []string{"LANG=en_US.UTF-8"}
}

// Open prepares argv on a new pseudo-terminal in dir, attached to task, and asks the window to show its tab.
// The process starts when the window sends the terminal's first size.
func (s *Service) Open(task tree.Addr, dir, title string, argv ...string) (tree.Addr, error) {
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Dir = dir
	cmd.Env = append(append(os.Environ(), "TERM=xterm-256color", "COLORTERM=truecolor"), locale()...)
	t := &term{id: uuid.NewString()[:8], title: title, dir: dir, task: task, cmd: cmd, subs: map[chan []byte]struct{}{}}
	s.mu.Lock()
	s.terms[t.id] = t
	s.order = append(s.order, t.id)
	s.mu.Unlock()
	a := addr(t.id)
	s.o.Publish("ui", map[string]any{"verb": "focus", "addr": a})
	if task != "" {
		s.tree.Changed(task)
	}
	return a, nil
}

func (s *Service) openTask(_ context.Context, n tree.Node, _ json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := s.Open(n.Addr, n.Fields["worktree"].(string), "Terminal", Shell("")...)
	if err != nil {
		return tree.Result{}, err
	}
	return tree.Result{Addr: a, Message: "opened " + string(a)}, nil
}

func (s *Service) lookup(id string) *term {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.terms[id]
}

func (s *Service) get(_ context.Context, a tree.Addr) (tree.Node, error) {
	t := s.lookup(a.Path())
	if t == nil {
		return tree.Node{}, fmt.Errorf("%w: %s", tree.ErrNotFound, a)
	}
	status, code := t.state()
	fields := map[string]any{"cwd": t.dir, "task": t.task, "status": status}
	if status == "exited" {
		fields["exitCode"] = code
	}
	return tree.Node{Title: t.title, Fields: fields}, nil
}

func (s *Service) children(_ context.Context, task tree.Addr) ([]tree.Summary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var list []tree.Summary
	for _, id := range s.order {
		if t := s.terms[id]; t.task == task {
			status, _ := t.state()
			list = append(list, tree.Summary{Addr: addr(id), Title: t.title, Status: status})
		}
	}
	return list, nil
}

func (s *Service) closeAction(_ context.Context, n tree.Node, _ json.RawMessage, _ tree.Actor) (tree.Result, error) {
	t := s.lookup(n.Addr.Path())
	if t == nil {
		return tree.Result{}, fmt.Errorf("%w: %s", tree.ErrNotFound, n.Addr)
	}
	s.close(t)
	return tree.Result{Message: "closed " + string(n.Addr)}, nil
}

func (s *Service) close(t *term) {
	s.remove(t)
	t.mu.Lock()
	if t.pty != nil {
		syscall.Kill(-t.cmd.Process.Pid, syscall.SIGHUP)
	} else {
		t.end(-1)
	}
	t.mu.Unlock()
	s.tree.Changed(addr(t.id), t.task)
}

// closeFirst makes remove close the terminals of the task and its sub-tasks before it runs.
func (s *Service) closeFirst(remove tree.Action) tree.Action {
	run := remove.Run
	remove.Run = func(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
		for _, t := range s.under(n.Addr) {
			s.close(t)
		}
		return run(ctx, n, args, by)
	}
	return remove
}

// under returns the terminals of task and its sub-tasks.
func (s *Service) under(task tree.Addr) []*term {
	s.mu.Lock()
	defer s.mu.Unlock()
	var list []*term
	for _, t := range s.terms {
		if t.task == task || strings.HasPrefix(string(t.task), string(task)+"/") {
			list = append(list, t)
		}
	}
	return list
}

// remove takes t out of the service's terminals and order; it does nothing when t is already gone.
func (s *Service) remove(t *term) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.terms[t.id] != t {
		return
	}
	delete(s.terms, t.id)
	s.order = slices.DeleteFunc(s.order, func(o string) bool { return o == t.id })
}

// pump copies the terminal's output to its scrollback and readers until the process ends, then removes the terminal.
func (s *Service) pump(t *term) {
	buf := make([]byte, 32<<10)
	for {
		n, err := t.pty.Read(buf)
		if n > 0 {
			t.write(buf[:n])
		}
		if err != nil {
			break
		}
	}
	t.cmd.Wait()
	t.pty.Close()
	// Remove before finish, so a reader that sees the socket close with 1000 finds the terminal gone.
	s.remove(t)
	t.finish(t.cmd.ProcessState.ExitCode())
	s.tree.Changed(addr(t.id), t.task)
}

func (t *term) write(p []byte) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.out = append(t.out, p...)
	if len(t.out) > 2*Scrollback {
		t.out = slices.Clone(t.out[len(t.out)-Scrollback:])
	}
	chunk := slices.Clone(p)
	for ch := range t.subs {
		select {
		case ch <- chunk:
		default:
			delete(t.subs, ch)
			close(ch)
		}
	}
}

func (t *term) finish(code int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.end(code)
}

// end marks the terminal exited and closes its readers; t.mu must be held.
func (t *term) end(code int) {
	t.exited, t.code = true, code
	for ch := range t.subs {
		close(ch)
	}
	clear(t.subs)
}

func (t *term) state() (string, int) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.exited {
		return "exited", t.code
	}
	return "running", 0
}

// attach returns the scrollback and a channel of later output, closed when the process ends or the reader falls behind.
func (t *term) attach() (replay []byte, out <-chan []byte, detach func()) {
	t.mu.Lock()
	defer t.mu.Unlock()
	ch := make(chan []byte, 256)
	replay = slices.Clone(t.out[max(0, len(t.out)-Scrollback):])
	if t.exited {
		close(ch)
	} else {
		t.subs[ch] = struct{}{}
	}
	return replay, ch, func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		if _, ok := t.subs[ch]; ok {
			delete(t.subs, ch)
			close(ch)
		}
	}
}

// resize is the text message the window sends when the terminal's size changes.
type resize struct {
	Cols uint16 `json:"cols"`
	Rows uint16 `json:"rows"`
}

// ServeWS streams terminal {id}: binary frames out are output (the scrollback first), binary frames in are input,
// and text frames in are resize messages. It closes with 1000 when the process has ended (the terminal is gone by then)
// and 1013 when the reader fell behind.
func (s *Service) ServeWS(w http.ResponseWriter, r *http.Request) {
	t := s.lookup(r.PathValue("id"))
	if t == nil {
		http.Error(w, "no terminal "+r.PathValue("id"), http.StatusNotFound)
		return
	}
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(1 << 20)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	go func() {
		defer cancel()
		s.input(ctx, t, c)
	}()
	replay, out, detach := t.attach()
	defer detach()
	if len(replay) > 0 {
		if err := c.Write(ctx, websocket.MessageBinary, replay); err != nil {
			return
		}
	}
	for {
		select {
		case <-ctx.Done():
			return
		case p, ok := <-out:
			if !ok {
				if status, _ := t.state(); status == "exited" {
					c.Close(websocket.StatusNormalClosure, "exited")
				} else {
					c.Close(websocket.StatusTryAgainLater, "fell behind")
				}
				return
			}
			if err := c.Write(ctx, websocket.MessageBinary, p); err != nil {
				return
			}
		}
	}
}

func (s *Service) input(ctx context.Context, t *term, c *websocket.Conn) {
	for {
		typ, p, err := c.Read(ctx)
		if err != nil {
			return
		}
		if typ == websocket.MessageBinary {
			t.mu.Lock()
			f := t.pty
			t.mu.Unlock()
			if f == nil {
				continue
			}
			if _, err := f.Write(p); err != nil && !errors.Is(err, os.ErrClosed) {
				return
			}
			continue
		}
		var sz resize
		if json.Unmarshal(p, &sz) == nil && sz.Cols > 0 && sz.Rows > 0 {
			s.resize(t, &pty.Winsize{Cols: sz.Cols, Rows: sz.Rows})
		}
	}
}

// resize starts the terminal's process at size the first time, and resizes its pseudo-terminal after that.
func (s *Service) resize(t *term, size *pty.Winsize) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.exited {
		return
	}
	if t.pty != nil {
		pty.Setsize(t.pty, size)
		return
	}
	f, err := pty.StartWithSize(t.cmd, size)
	if err != nil {
		t.end(-1)
		go s.tree.Changed(addr(t.id), t.task)
		return
	}
	t.pty = f
	go s.pump(t)
}
