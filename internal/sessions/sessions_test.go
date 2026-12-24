package sessions_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/gitx"
	"github.com/crashPopeye/layer8/internal/harness"
	"github.com/crashPopeye/layer8/internal/projects"
	"github.com/crashPopeye/layer8/internal/sessions"
	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/tasks"
	"github.com/crashPopeye/layer8/internal/tree"
)

type fakeHarness struct {
	starts chan *fakeProc
	probes atomic.Int32
}

func (h *fakeHarness) Start(_ context.Context, o harness.StartOptions, sink harness.Sink) (harness.Proc, error) {
	p := &fakeProc{opts: o, sink: sink, sent: make(chan harness.UserMessage, 10), now: make(chan string, 10), done: make(chan struct{})}
	h.starts <- p
	return p, nil
}

func (h *fakeHarness) Probe(context.Context, string) (harness.Capabilities, error) {
	h.probes.Add(1)
	return harness.Capabilities{Commands: []harness.Command{{Name: "review"}}}, nil
}

type fakeProc struct {
	opts       harness.StartOptions
	sink       harness.Sink
	sent       chan harness.UserMessage
	now        chan string
	once       sync.Once
	done       chan struct{}
	beforeExit func()
}

func (p *fakeProc) Send(msg harness.UserMessage) error { p.sent <- msg; return nil }

func (p *fakeProc) SendNow(_ context.Context, id string) error { p.now <- id; return nil }

func (p *fakeProc) Interrupt(context.Context) error {
	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{"subtype": "error_during_execution", "isError": true}})
	return nil
}

func (p *fakeProc) Close(time.Duration) { p.exit(nil) }

func (p *fakeProc) Done() <-chan struct{} { return p.done }

func (p *fakeProc) exit(err error) {
	p.once.Do(func() {
		if p.beforeExit != nil {
			p.beforeExit()
		}
		close(p.done)
		p.sink.OnExit(err)
	})
}

// take receives the next message and reports it delivered.
func (p *fakeProc) take(t *testing.T) harness.UserMessage {
	t.Helper()
	msg := recv(t, p.sent)
	p.sink.OnEvent(harness.Event{Type: harness.EventDelivered, Data: map[string]any{"id": msg.ID}})
	return msg
}

// turn answers one message and ends the turn as harness session h-1.
func (p *fakeProc) turn(t *testing.T, cost float64) harness.UserMessage {
	t.Helper()
	msg := p.take(t)
	p.sink.OnEvent(harness.Event{Type: harness.EventText, Partial: true, Data: map[string]any{"text": "o"}})
	p.sink.OnEvent(harness.Event{Type: harness.EventText, Data: map[string]any{"text": "ok"}})
	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{"sessionId": "h-1", "costUsd": cost, "contextTokens": 1200}})
	return msg
}

func recv[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(3 * time.Second):
		t.Fatal("timed out")
	}
	var zero T
	return zero
}

type env struct {
	t      *testing.T
	db     *sql.DB
	tree   *tree.Tree
	h      *fakeHarness
	m      *sessions.Manager
	task   tree.Addr
	opened [][]string
	events chan any
	slow   atomic.Bool
}

func newEnv(t *testing.T, o sessions.Options) *env {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	e := &env{t: t, db: db, events: make(chan any, 1000)}
	e.register(o)
	repo := gitRepo(t)
	e.ok("app", "add-project", `{"path":"`+repo+`"}`)
	e.task = e.ok(tree.Addr("project:"+filepath.Base(repo)), "create-task", `{"title":"Eng 482"}`).Addr
	return e
}

// register builds the tree and the manager on e.db, as the daemon does at start.
func (e *env) register(o sessions.Options) {
	e.tree = tree.New(e.db)
	e.h = &fakeHarness{starts: make(chan *fakeProc, 10)}
	projects.Register(e.tree, e.db, "test")
	ts := tasks.Register(e.tree, e.db, tasks.Options{Home: e.t.TempDir()})
	o.Harnesses = map[string]harness.Harness{"claude": e.h}
	o.Publish = func(name string, data any) {
		if e.slow.Load() {
			time.Sleep(time.Millisecond)
		}
		if name == "session" {
			e.events <- data
		}
	}
	o.OpenTerminal = func(task tree.Addr, dir, _ string, argv ...string) (tree.Addr, error) {
		e.opened = append(e.opened, append([]string{string(task), dir}, argv...))
		return "terminal:t1", nil
	}
	e.m = sessions.Register(e.tree, e.db, ts, o)
}

func gitRepo(t *testing.T) string {
	t.Helper()
	dir, _ := filepath.EvalSymlinks(t.TempDir())
	dir = filepath.Join(dir, "api-gateway")
	for _, args := range [][]string{{"init", "-q", "-b", "trunk", dir}, {"-C", dir, "commit", "-q", "--allow-empty", "-m", "init"}} {
		if _, err := gitx.Run(t.Context(), ".", append([]string{"-c", "user.name=t", "-c", "user.email=t@t"}, args...)...); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func (e *env) as(by tree.Actor, target tree.Addr, action, args string) tree.Result {
	e.t.Helper()
	return e.tree.Do(e.t.Context(), by, []tree.Op{{Target: target, Action: action, Args: json.RawMessage(args)}})[0]
}

func (e *env) ok(target tree.Addr, action, args string) tree.Result {
	e.t.Helper()
	r := e.as(tree.Actor{Kind: "user"}, target, action, args)
	if !r.OK {
		e.t.Fatalf("%s %s: %s", target, action, r.Message)
	}
	return r
}

func (e *env) get(addr tree.Addr) tree.Node {
	e.t.Helper()
	n, err := e.tree.Get(e.t.Context(), tree.Actor{Kind: "user"}, addr, 1)
	if err != nil {
		e.t.Fatal(err)
	}
	return n
}

func (e *env) waitStatus(addr tree.Addr, want string) tree.Node {
	e.t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for {
		n := e.get(addr)
		if n.Fields["status"] == want {
			return n
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("%s status = %v, want %s", addr, n.Fields["status"], want)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func (e *env) start(args string) (tree.Addr, *fakeProc) {
	e.t.Helper()
	s := e.ok(e.task, "start-session", args).Addr
	p := recv(e.t, e.h.starts)
	e.waitStatus(s, "running")
	return s, p
}

func (e *env) eventTypes(s tree.Addr) []string {
	e.t.Helper()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/sessions/"+s.Path()+"/events", nil)
	req.SetPathValue("id8", s.Path())
	e.m.ServeEvents(rec, req)
	var body struct{ Events []sessions.Event }
	json.Unmarshal(rec.Body.Bytes(), &body)
	var types []string
	for _, ev := range body.Events {
		types = append(types, string(ev.Type))
	}
	return types
}

func TestStartSessionWiresTheHarness(t *testing.T) {
	e := newEnv(t, sessions.Options{MCPURL: "http://127.0.0.1:7979/mcp", Token: "tok"})
	s, p := e.start(`{"skill":"research","prompt":"the auth flow","model":"opus","permissionMode":"acceptEdits"}`)
	msg := p.turn(t, 0.25)
	if msg.Text != "/research the auth flow" {
		t.Fatalf("message = %q", msg.Text)
	}
	o := p.opts
	task := e.get(e.task)
	if o.Cwd != task.Fields["worktree"] || !slices.Equal(o.AddDirs, []string{task.Fields["artifacts"].(string)}) ||
		!slices.Contains(o.Env, "LAYER8_ARTIFACTS="+task.Fields["artifacts"].(string)) || o.Model != "opus" || o.PermissionMode != "acceptEdits" ||
		o.MCPURL != "http://127.0.0.1:7979/mcp" || o.MCPHeaders["X-Layer8-Session"] != s.Path() || o.MCPHeaders["Authorization"] != "Bearer tok" ||
		!slices.Equal(o.AllowedTools, []string{"ListMcpResourcesTool", "ReadMcpResourceTool"}) || !strings.Contains(o.AppendSystemPrompt, string(s)) ||
		!strings.Contains(o.AppendSystemPrompt, "do not read it all") {
		t.Fatalf("start options = %+v", o)
	}
	n := e.waitStatus(s, "idle")
	if n.Title != "research" || n.Fields["harnessSessionId"] != "h-1" || n.Fields["costUsd"] != 0.25 || n.Fields["contextTokens"] != 1200 || n.Fields["createdBy"] != "user" {
		t.Fatalf("session = %+v", n)
	}
	if got := e.eventTypes(s); !slices.Equal(got, []string{"user", "delivered", "text", "result"}) {
		t.Fatalf("stored events = %v", got)
	}
	children := e.get(e.task).Children
	if !slices.ContainsFunc(children, func(c tree.Summary) bool { return c.Addr == s && c.Status == "idle" }) {
		t.Fatalf("task children = %+v", children)
	}
	var partial bool
	for len(e.events) > 0 {
		b, _ := json.Marshal(<-e.events)
		partial = partial || strings.Contains(string(b), `"partial":true`)
	}
	if !partial {
		t.Fatal("partial deltas were not streamed")
	}
}

func TestStartSessionFallsBackToUserDefaults(t *testing.T) {
	e := newEnv(t, sessions.Options{Defaults: func() map[string]string {
		return map[string]string{"harness": "claude", "model": "opus", "effort": "high", "permissionMode": "bypassPermissions"}
	}})
	s := e.ok(e.task, "start-session", `{"effort":"low"}`).Addr
	n := e.get(s)
	for k, want := range map[string]string{"harness": "claude", "model": "opus", "effort": "low", "permissionMode": "bypassPermissions"} {
		if n.Fields[k] != want {
			t.Errorf("%s = %v, want %s", k, n.Fields[k], want)
		}
	}
}

func TestQueueIsFIFOAndCapped(t *testing.T) {
	e := newEnv(t, sessions.Options{Max: 2})
	a, pa := e.start(`{"prompt":"a"}`)
	b, pb := e.start(`{"prompt":"b"}`)
	c := e.ok(e.task, "start-session", `{"prompt":"c"}`).Addr
	d := e.ok(e.task, "start-session", `{"prompt":"d"}`).Addr
	e.waitStatus(c, "queued")
	e.waitStatus(d, "queued")
	if len(e.h.starts) != 0 {
		t.Fatal("a third process started over the cap")
	}

	pa.turn(t, 0)
	e.waitStatus(a, "idle")
	pc := recv(t, e.h.starts)
	if msg := recv(t, pc.sent); msg.Text != "c" {
		t.Fatalf("first dequeued = %q, want c", msg.Text)
	}
	e.waitStatus(c, "running")
	e.waitStatus(d, "queued")

	pb.turn(t, 0)
	pd := recv(t, e.h.starts)
	if msg := recv(t, pd.sent); msg.Text != "d" {
		t.Fatalf("second dequeued = %q, want d", msg.Text)
	}
	e.waitStatus(b, "idle")
	e.waitStatus(d, "running")
}

func TestFullPoolEvictsTheOldestIdleProcess(t *testing.T) {
	e := newEnv(t, sessions.Options{Max: 1})
	a, pa := e.start(`{"prompt":"a"}`)
	pa.turn(t, 0)
	e.waitStatus(a, "idle")
	b := e.ok(e.task, "start-session", `{"prompt":"b"}`).Addr
	recv(t, pa.done)
	recv(t, e.h.starts)
	e.waitStatus(b, "running")
	e.waitStatus(a, "idle")
}

func TestIdleProcessClosesAndResumes(t *testing.T) {
	e := newEnv(t, sessions.Options{IdleAfter: 30 * time.Millisecond})
	s, p := e.start(`{"prompt":"hello"}`)
	p.turn(t, 0.5)
	recv(t, p.done)
	e.waitStatus(s, "idle")

	e.ok(s, "say", `{"text":"again","files":["/w/a.go"],"images":[{"mediaType":"image/png","data":"cG5n"}]}`)
	p2 := recv(t, e.h.starts)
	if p2.opts.ResumeID != "h-1" || p2.opts.Fork {
		t.Fatalf("resume options = %+v", p2.opts)
	}
	msg := p2.turn(t, 0.25)
	if msg.Text != "again" || msg.Files[0] != "/w/a.go" || string(msg.Images[0].Data) != "png" {
		t.Fatalf("resumed message = %+v", msg)
	}
	if n := e.waitStatus(s, "idle"); n.Fields["costUsd"] != 0.75 {
		t.Fatalf("cost = %v, want the sum of both processes", n.Fields["costUsd"])
	}
}

func (p *fakeProc) system(subtype string, tasks ...any) {
	p.sink.OnEvent(harness.Event{Type: harness.EventSystem, Data: map[string]any{"subtype": subtype, "tasks": tasks}})
}

func (p *fakeProc) stillOpen(t *testing.T) {
	t.Helper()
	select {
	case <-p.done:
		t.Fatal("the process closed while its background task ran")
	case <-time.After(100 * time.Millisecond):
	}
}

func TestBackgroundTasksKeepTheSessionRunning(t *testing.T) {
	e := newEnv(t, sessions.Options{IdleAfter: 20 * time.Millisecond, WakeAfter: 50 * time.Millisecond})
	s, p := e.start(`{"prompt":"watch CI"}`)
	p.system("background_tasks_changed", map[string]any{"task_id": "b1"})
	p.turn(t, 0.1)
	p.stillOpen(t)
	e.waitStatus(s, "running")

	p.system("background_tasks_changed")
	if n := e.get(s); n.Fields["status"] != "running" {
		t.Fatalf("status = %v before the agent could wake up", n.Fields["status"])
	}
	p.system("init")
	p.stillOpen(t)
	e.waitStatus(s, "running")

	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{"sessionId": "h-1"}})
	e.waitStatus(s, "idle")
	recv(t, p.done)
}

func TestSessionGoesIdleWhenItsStoppedTasksDoNotWakeIt(t *testing.T) {
	e := newEnv(t, sessions.Options{WakeAfter: 20 * time.Millisecond})
	s, p := e.start(`{"prompt":"watch CI"}`)
	p.system("background_tasks_changed", map[string]any{"task_id": "b1"})
	p.turn(t, 0.1)
	p.system("background_tasks_changed")
	e.waitStatus(s, "idle")
}

func TestApprovalFlowAndActorGuard(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"write"}`)
	p.take(t)
	decisions := make(chan harness.Decision, 2)
	ask := func(id string) {
		p.sink.OnPermission(harness.PermissionRequest{ID: id, Tool: "Write", Input: json.RawMessage(`{"file_path":"a.txt"}`)},
			func(d harness.Decision) { decisions <- d })
	}
	ask("perm-1")
	n := e.waitStatus(s, "waiting")
	pending, _ := json.Marshal(n.Fields["approvals"])
	if !strings.Contains(string(pending), `"tool":"Write"`) || !slices.ContainsFunc(n.Actions, func(a tree.Action) bool { return a.Name == "allow" }) {
		t.Fatalf("waiting session = %s %+v", pending, n.Actions)
	}
	for _, by := range []tree.Actor{{Kind: "session", ID: s.Path()}, {Kind: "mcp"}, {Kind: "plugin", ID: "x"}, {Kind: "cli"}} {
		if r := e.as(by, s, "allow", `{}`); r.OK || !strings.Contains(r.Message, "only the user") {
			t.Fatalf("allow by %s = %+v", by, r)
		}
	}
	e.ok(s, "allow", `{"always":true}`)
	if d := recv(t, decisions); !d.Allow || !d.Always {
		t.Fatalf("decision = %+v", d)
	}
	e.waitStatus(s, "running")

	ask("perm-2")
	e.waitStatus(s, "waiting")
	e.ok(s, "deny", `{"message":"not that file"}`)
	if d := recv(t, decisions); d.Allow || d.Message != "not that file" {
		t.Fatalf("decision = %+v", d)
	}
	if r := e.as(tree.Actor{Kind: "user"}, s, "deny", `{"approval":99}`); r.OK {
		t.Fatal("deny on a running session succeeded")
	}
	var statuses []string
	rows, _ := e.db.Query(`SELECT status || ':' || decided_by FROM approvals ORDER BY id`)
	for rows.Next() {
		var st string
		rows.Scan(&st)
		statuses = append(statuses, st)
	}
	if !slices.Equal(statuses, []string{"allowed:user", "denied:user"}) {
		t.Fatalf("approvals = %v", statuses)
	}
	if got := e.eventTypes(s); !slices.Equal(got, []string{"user", "delivered", "approval", "approval", "approval", "approval"}) {
		t.Fatalf("events = %v", got)
	}
}

func TestInterruptDeniesPendingApprovals(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"write"}`)
	p.take(t)
	decisions := make(chan harness.Decision, 1)
	p.sink.OnPermission(harness.PermissionRequest{ID: "perm-1", Tool: "Bash"}, func(d harness.Decision) { decisions <- d })
	e.waitStatus(s, "waiting")
	e.ok(s, "interrupt", `{}`)
	if d := recv(t, decisions); d.Allow {
		t.Fatalf("decision = %+v", d)
	}
	e.waitStatus(s, "idle")
}

// userEvents returns the data of the session's stored user events, as the app reads them.
func (e *env) userEvents(s tree.Addr) []map[string]any {
	e.t.Helper()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/sessions/"+s.Path()+"/events", nil)
	req.SetPathValue("id8", s.Path())
	e.m.ServeEvents(rec, req)
	var body struct {
		Events []struct {
			Type string
			Data map[string]any
		}
	}
	json.Unmarshal(rec.Body.Bytes(), &body)
	var list []map[string]any
	for _, ev := range body.Events {
		if ev.Type == string(harness.EventUser) {
			list = append(list, ev.Data)
		}
	}
	return list
}

func TestSayStoresPastesOnTheUserEvent(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"a"}`)
	p.take(t)
	e.ok(s, "say", `{"text":"look: 0123456789 thanks","pastes":[{"start":6,"end":16},{"start":3,"end":8},{"start":20,"end":99}]}`)
	if msg := p.take(t); msg.Text != "look: 0123456789 thanks" {
		t.Fatalf("agent got %q, want the text as sent", msg.Text)
	}
	users := e.userEvents(s)
	if len(users) != 2 {
		t.Fatalf("user events = %v", users)
	}
	if _, ok := users[0]["pastes"]; ok {
		t.Fatalf("a message without pastes stored %v", users[0])
	}
	got, _ := json.Marshal(users[1]["pastes"])
	if string(got) != `[{"end":16,"start":6},{"end":23,"start":20}]` {
		t.Fatalf("stored pastes = %s", got)
	}
}

func TestStartSessionShiftsPastesPastTheSkill(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"skill":"layer8:plan","prompt":"  PASTE then","pastes":[{"start":2,"end":7}]}`)
	if msg := p.take(t); msg.Text != "/layer8:plan PASTE then" {
		t.Fatalf("agent got %q", msg.Text)
	}
	users := e.userEvents(s)
	got, _ := json.Marshal(users[0]["pastes"])
	if string(got) != `[{"end":18,"start":13}]` {
		t.Fatalf("stored pastes = %s", got)
	}
	if text := users[0]["text"].(string); text[13:18] != "PASTE" {
		t.Fatalf("range points at %q", text[13:18])
	}
}

func TestOneResultCanAnswerSeveralMessages(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"a"}`)
	p.take(t)
	e.ok(s, "say", `{"text":"b"}`)
	p.take(t)
	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{}})
	e.waitStatus(s, "idle")
}

func TestSendNow(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"a"}`)
	p.take(t)
	say := func(args string) string {
		r := e.ok(s, "say", args)
		recv(t, p.sent)
		return r.Data.(map[string]string)["message"]
	}
	b, c := say(`{"text":"b"}`), say(`{"text":"c"}`)

	e.ok(s, "send-now", `{}`)
	if got := recv(t, p.now); got != b {
		t.Fatalf("send-now without a message sent %q, want the oldest %q", got, b)
	}
	e.ok(s, "send-now", `{"message":"`+c+`"}`)
	if got := recv(t, p.now); got != c {
		t.Fatalf("send-now sent %q, want %q", got, c)
	}
	d := say(`{"text":"d","now":true}`)
	if got := recv(t, p.now); got != d {
		t.Fatalf("say now sent %q now, want %q", got, d)
	}
	if r := e.as(tree.Actor{Kind: "mcp"}, s, "send-now", `{"message":"nope"}`); r.OK {
		t.Fatal("send-now of an unknown message succeeded")
	}

	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{}})
	e.waitStatus(s, "running")
	for _, id := range []string{b, c, d} {
		p.sink.OnEvent(harness.Event{Type: harness.EventDelivered, Data: map[string]any{"id": id}})
	}
	p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{}})
	e.waitStatus(s, "idle")
}

func TestSendNowReordersMessagesWaitingForAProcess(t *testing.T) {
	e := newEnv(t, sessions.Options{Max: 1})
	a, pa := e.start(`{"prompt":"a"}`)
	c := e.ok(e.task, "start-session", `{"prompt":"c1"}`).Addr
	e.waitStatus(c, "queued")
	e.ok(c, "say", `{"text":"c2"}`)
	id := e.ok(c, "say", `{"text":"c3"}`).Data.(map[string]string)["message"]
	e.ok(c, "send-now", `{"message":"`+id+`"}`)

	pa.turn(t, 0)
	e.waitStatus(a, "idle")
	pc := recv(t, e.h.starts)
	var got []string
	for range 3 {
		got = append(got, recv(t, pc.sent).Text)
	}
	if !slices.Equal(got, []string{"c3", "c1", "c2"}) {
		t.Fatalf("delivery order = %v", got)
	}
}

func TestCrashCloseAndRestartRecovery(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	crashed, p := e.start(`{"prompt":"crash"}`)
	p.exit(errors.New("claude exited: exit status 2: out of cheese"))
	if n := e.waitStatus(crashed, "failed"); !strings.Contains(n.Fields["error"].(string), "out of cheese") {
		t.Fatalf("failed session = %+v", n.Fields)
	}

	closed, p := e.start(`{"prompt":"bye"}`)
	e.ok(closed, "close", `{}`)
	recv(t, p.done)
	e.waitStatus(closed, "done")

	running, p := e.start(`{"prompt":"write"}`)
	p.turn(t, 0)
	e.waitStatus(running, "idle")
	e.ok(running, "say", `{"text":"write"}`)
	recv(t, p.sent)
	p.sink.OnPermission(harness.PermissionRequest{ID: "perm-1", Tool: "Write"}, func(harness.Decision) {})
	e.waitStatus(running, "waiting")

	e.register(sessions.Options{})
	n := e.get(running)
	if approvals, _ := json.Marshal(n.Fields["approvals"]); n.Fields["status"] != "idle" || string(approvals) != "[]" {
		t.Fatalf("after restart = %+v", n.Fields)
	}
	e.ok(running, "say", `{"text":"go on"}`)
	if p := recv(t, e.h.starts); p.opts.ResumeID != "h-1" {
		t.Fatalf("resume id = %q", p.opts.ResumeID)
	}
	e.waitStatus(closed, "done")
	e.waitStatus(crashed, "failed")
}

func TestHereAndSessionCreatedSessions(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s := e.ok(e.task, "start-session", `{"title":"Plan"}`).Addr
	by := tree.Actor{Kind: "session", ID: s.Path()}
	n, err := e.tree.Get(t.Context(), by, "here", 0)
	if err != nil || n.Addr != e.task {
		t.Fatalf("here = %v, %v", n.Addr, err)
	}
	if _, err := e.tree.Get(t.Context(), tree.Actor{Kind: "user"}, "here", 0); err == nil {
		t.Fatal("here resolved for the user")
	}
	child := e.as(by, "here", "start-session", `{"title":"Implement"}`)
	if !child.OK || e.get(child.Addr).Fields["createdBy"] != by.String() {
		t.Fatalf("child = %+v", child)
	}
	var logged int
	e.db.QueryRow(`SELECT count(*) FROM actions_log WHERE actor_kind = 'session' AND actor_id = ? AND action = 'start-session' AND ok`, s.Path()).Scan(&logged)
	if logged != 1 {
		t.Fatalf("actions_log rows = %d", logged)
	}
	if len(e.h.starts) != 0 {
		t.Fatal("a session without a prompt started a process")
	}
}

func TestForkSetAndOpenTerminal(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"hello","model":"sonnet"}`)
	p.turn(t, 0)
	e.waitStatus(s, "idle")

	fork := e.ok(s, "fork", `{}`).Addr
	if n := e.get(fork); n.Title != "hello (fork)" || n.Fields["model"] != "sonnet" || n.Fields["status"] != "idle" {
		t.Fatalf("fork = %+v", n)
	}
	if got := e.eventTypes(fork); !slices.Equal(got, []string{"user", "delivered", "text", "result"}) {
		t.Fatalf("fork events = %v", got)
	}
	e.ok(fork, "say", `{"text":"branch off"}`)
	pf := recv(t, e.h.starts)
	if pf.opts.ResumeID != "h-1" || !pf.opts.Fork {
		t.Fatalf("fork start = %+v", pf.opts)
	}

	e.ok(s, "set", `{"model":"opus","effort":"high"}`)
	recv(t, p.done)
	e.ok(s, "say", `{"text":"go"}`)
	if p2 := recv(t, e.h.starts); p2.opts.Model != "opus" || p2.opts.Effort != "high" {
		t.Fatalf("restart after set = %+v", p2.opts)
	} else {
		p2.turn(t, 0)
		e.waitStatus(s, "idle")
		if r := e.ok(s, "open-terminal", `{}`); r.Addr != "terminal:t1" {
			t.Fatalf("open-terminal = %+v", r)
		}
		recv(t, p2.done)
	}
	if len(e.opened) != 1 || e.opened[0][0] != string(e.task) || e.opened[0][1] != e.get(e.task).Fields["worktree"] || e.opened[0][len(e.opened[0])-1] != "claude --resume 'h-1'" {
		t.Fatalf("opened = %v", e.opened)
	}
}

func TestCapabilitiesAreCached(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	for range 2 {
		rec := httptest.NewRecorder()
		e.m.ServeCapabilities(rec, httptest.NewRequest(http.MethodGet, "/api/capabilities?task="+string(e.task), nil))
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"review"`) {
			t.Fatalf("capabilities = %d %s", rec.Code, rec.Body)
		}
	}
	if n := e.h.probes.Load(); n != 1 {
		t.Fatalf("probes = %d, want 1", n)
	}
}

func TestCapabilitiesOfAProject(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	var name string
	e.db.QueryRow(`SELECT name FROM projects`).Scan(&name)
	for addr, code := range map[string]int{"project:" + name: 200, "project:ghost": 404} {
		rec := httptest.NewRecorder()
		e.m.ServeCapabilities(rec, httptest.NewRequest(http.MethodGet, "/api/capabilities?task="+addr, nil))
		if rec.Code != code {
			t.Fatalf("%s: capabilities = %d %s", addr, rec.Code, rec.Body)
		}
	}
}

func TestUsageNode(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"hi","title":"research"}`)
	p.take(t)
	p.sink.OnEvent(harness.Event{Type: harness.EventLimits, Data: map[string]any{"limits": []harness.Limit{
		{Window: "5h", UsedPercent: 42, ResetsAt: 1764252000}, {Window: "weekly", UsedPercent: 18, ResetsAt: 1764720000}}}})
	p.sink.OnEvent(harness.Event{Type: harness.EventLimits, Data: map[string]any{"limits": []harness.Limit{{Window: "weekly", UsedPercent: 19, ResetsAt: 1764720000}}}})
	for range 2 {
		p.sink.OnEvent(harness.Event{Type: harness.EventResult, Data: map[string]any{"sessionId": "h-1", "contextTokens": 370, "contextWindow": 200000,
			"tokens": harness.Tokens{Input: 10, Output: 20, CacheRead: 300, CacheWrite: 40}}})
	}
	if n := e.waitStatus(s, "idle"); n.Fields["contextWindow"] != 200000 {
		t.Fatalf("contextWindow = %v", n.Fields["contextWindow"])
	}
	if got := e.eventTypes(s); !slices.Equal(got, []string{"user", "delivered", "result", "result"}) {
		t.Fatalf("stored events = %v, want limits kept out of the transcript", got)
	}
	if !slices.ContainsFunc(e.get("app").Children, func(c tree.Summary) bool { return c.Addr == "usage" }) {
		t.Fatal("usage is not a child of app")
	}
	raw, _ := json.Marshal(e.get("usage").Fields)
	var u struct {
		Limits []struct {
			Harness, Window string
			UsedPercent     float64
			ResetsAt        int64
		}
		Today []struct {
			Session, Task, Title, Harness        string
			Input, Output, CacheRead, CacheWrite int
		}
	}
	json.Unmarshal(raw, &u)
	if len(u.Limits) != 2 || u.Limits[0].Harness != "claude" || u.Limits[0].Window != "5h" || u.Limits[0].UsedPercent != 42 ||
		u.Limits[1].Window != "weekly" || u.Limits[1].UsedPercent != 19 || u.Limits[1].ResetsAt != 1764720000 {
		t.Fatalf("limits = %s", raw)
	}
	if len(u.Today) != 1 || u.Today[0].Session != string(s) || u.Today[0].Task != string(e.task) || u.Today[0].Title != "research" ||
		u.Today[0].Input != 20 || u.Today[0].Output != 40 || u.Today[0].CacheRead != 600 || u.Today[0].CacheWrite != 80 {
		t.Fatalf("today = %s", raw)
	}
}

func TestArchivedTaskSessionsAreReadOnly(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s, p := e.start(`{"prompt":"hi"}`)
	p.turn(t, 0)
	e.waitStatus(s, "idle")
	e.ok(s, "close", `{}`)
	e.ok(e.task, "archive", `{}`)

	n := e.get(s)
	if n.Fields["taskStatus"] != "archived" {
		t.Fatalf("taskStatus = %v", n.Fields["taskStatus"])
	}
	for _, a := range n.Actions {
		if slices.Contains([]string{"say", "set", "fork", "open-terminal"}, a.Name) {
			t.Fatalf("archived session offers %s", a.Name)
		}
	}
	if got := e.eventTypes(s); !slices.Contains(got, "user") || !slices.Contains(got, "result") {
		t.Fatalf("events = %v", got)
	}
}

func TestRemoveTaskStopsItsSessionsFirst(t *testing.T) {
	e := newEnv(t, sessions.Options{Max: 2})
	sub := e.ok(e.task, "create-subtask", `{"name":"pr1"}`).Addr
	worktree := e.get(e.task).Fields["worktree"].(string)
	s, p := e.start(`{"prompt":"hi"}`)
	p.take(t)
	running := e.ok(sub, "start-session", `{"prompt":"hi"}`).Addr
	subProc := recv(t, e.h.starts)
	queued := e.ok(sub, "start-session", `{"prompt":"hi"}`).Addr
	e.waitStatus(queued, "queued")

	stopped := false
	var late, said tree.Result
	var messages int
	ctx, cancel := context.WithCancel(t.Context())
	p.beforeExit = func() {
		_, err := os.Stat(worktree)
		stopped = err == nil
		late = e.as(tree.Actor{Kind: "user"}, sub, "start-session", `{"prompt":"late"}`)
		said = e.as(tree.Actor{Kind: "user"}, s, "say", `{"text":"late"}`)
		messages = len(e.userEvents(s))
		cancel()
	}
	own := tree.Actor{Kind: "session", ID: s.Path()}
	if r := e.tree.Do(ctx, own, []tree.Op{{Target: e.task, Action: "remove"}})[0]; !r.OK {
		t.Fatalf("a session removing its own task: %s", r.Message)
	}
	if late.OK || said.OK {
		t.Fatalf("work started while the task was being removed: %+v, %+v", late, said)
	}
	if messages != 1 {
		t.Fatalf("the transcript has %d user messages, want only the first", messages)
	}

	recv(t, subProc.done)
	if !stopped {
		t.Fatal("the worktree was gone before its session stopped")
	}
	for _, a := range []tree.Addr{e.task, sub, s, running, queued} {
		if _, err := e.tree.Get(t.Context(), tree.Actor{Kind: "user"}, a, 0); !errors.Is(err, tree.ErrNotFound) {
			t.Fatalf("get %s err = %v, want not found", a, err)
		}
	}
	if e.m.Busy() {
		t.Fatal("a removed session is still busy")
	}
}

func TestEventsArePublishedInIDOrder(t *testing.T) {
	e := newEnv(t, sessions.Options{Max: 2})
	s, p := e.start(`{"prompt":"go"}`)
	e.slow.Store(true)
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() { p.sink.OnEvent(harness.Event{Type: harness.EventText, Data: map[string]any{"text": "x"}}) })
		wg.Go(func() { e.ok(s, "say", fmt.Sprintf(`{"text":"m%d"}`, i)) })
	}
	wg.Wait()
	var last int64
	for len(e.events) > 0 {
		b, _ := json.Marshal(<-e.events)
		var d struct{ Events []sessions.Event }
		json.Unmarshal(b, &d)
		for _, ev := range d.Events {
			if ev.ID != 0 && ev.ID <= last {
				t.Fatalf("event %d published after %d", ev.ID, last)
			}
			last = max(last, ev.ID)
		}
	}
}

func TestPartialDeltasAreBatchedAndPrecedeTheFinalEvent(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	_, p := e.start(`{"prompt":"hi"}`)
	p.take(t)
	for len(e.events) > 0 {
		<-e.events
	}
	var want strings.Builder
	for i := range 100 {
		chunk := fmt.Sprintf("t%d ", i)
		want.WriteString(chunk)
		p.sink.OnEvent(harness.Event{Type: harness.EventText, Partial: true, Data: map[string]any{"text": chunk}})
	}
	p.sink.OnEvent(harness.Event{Type: harness.EventText, Data: map[string]any{"text": want.String()}})

	var publishes int
	var partial strings.Builder
	for final := false; !final; {
		b, _ := json.Marshal(recv(t, e.events))
		publishes++
		var msg struct{ Events []sessions.Event }
		json.Unmarshal(b, &msg)
		for _, ev := range msg.Events {
			if !ev.Partial {
				final = ev.Type == harness.EventText
				continue
			}
			if final {
				t.Fatal("partial event after the final text")
			}
			partial.WriteString(ev.Data.(map[string]any)["text"].(string))
		}
	}
	if partial.String() != want.String() {
		t.Fatalf("partial text = %q, want %q", partial.String(), want.String())
	}
	if publishes >= 100 {
		t.Fatalf("%d session publishes for 100 deltas", publishes)
	}
}

func TestSessionPinnedShortcuts(t *testing.T) {
	e := newEnv(t, sessions.Options{})
	s := e.ok(e.task, "start-session", `{}`).Addr
	e.ok(s, "add-shortcut", `{"label":"Logs","url":"https://grafana.example/logs"}`)
	b, _ := json.Marshal(e.get(s).Fields["shortcuts"])
	if string(b) != `[{"label":"Logs","url":"https://grafana.example/logs"}]` {
		t.Fatalf("shortcuts = %s", b)
	}
	e.ok(s, "remove-shortcut", `{"label":"Logs"}`)
	if b, _ := json.Marshal(e.get(s).Fields["shortcuts"]); string(b) != `[]` {
		t.Fatalf("shortcuts after removal = %s", b)
	}
}
