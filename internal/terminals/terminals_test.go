package terminals_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/terminals"
	"github.com/crashPopeye/layer8/internal/tree"
)

func TestOpenAttachReplayExitClose(t *testing.T) {
	f := setup(t)
	r := f.do("task:eng-482", "open-terminal")
	if !r.OK || r.Addr.Kind() != "terminal" {
		t.Fatalf("open-terminal = %+v", r)
	}
	if len(f.ui) != 1 || f.ui[0] != `ui {"addr":"`+string(r.Addr)+`","verb":"focus"}` {
		t.Fatalf("ui events = %v", f.ui)
	}
	tr, dir, do := f.tree, f.dir, f.do
	task, _ := tr.Get(t.Context(), tree.Actor{Kind: "user"}, "task:eng-482", 1)
	if len(task.Children) != 1 || task.Children[0].Addr != r.Addr || task.Children[0].Status != "running" {
		t.Fatalf("task children = %+v", task.Children)
	}

	url := f.url(r.Addr)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()

	c, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	c.Write(ctx, websocket.MessageText, []byte(`{"cols":100,"rows":30}`))
	c.Write(ctx, websocket.MessageBinary, []byte("echo size=$(stty size) pwd=$(pwd)\n"))
	want := "size=30 100 pwd=" + dir
	readUntil(t, ctx, c, want)
	c.CloseNow()

	c, _, err = websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, replay, err := c.Read(ctx); err != nil || !strings.Contains(string(replay), want) {
		t.Fatalf("replay = %q, %v", replay, err)
	}
	c.Write(ctx, websocket.MessageBinary, []byte("exit 3\n"))
	for {
		if _, _, err := c.Read(ctx); err != nil {
			if websocket.CloseStatus(err) != websocket.StatusNormalClosure {
				t.Fatalf("after exit: %v", err)
			}
			break
		}
	}
	n, _ := tr.Get(t.Context(), tree.Actor{Kind: "user"}, r.Addr, 0)
	if n.Fields["status"] != "exited" || n.Fields["exitCode"] != 3 {
		t.Fatalf("after exit = %+v", n.Fields)
	}

	if res := do(r.Addr, "close"); !res.OK {
		t.Fatalf("close = %+v", res)
	}
	if _, err := tr.Get(t.Context(), tree.Actor{Kind: "user"}, r.Addr, 0); !errors.Is(err, tree.ErrNotFound) {
		t.Fatalf("after close err = %v", err)
	}
}

func TestOpenSetsUTF8Locale(t *testing.T) {
	for _, tc := range []struct{ lang, want string }{{"", "en_US.UTF-8"}, {"fr_FR.UTF-8", "fr_FR.UTF-8"}} {
		t.Run(tc.want, func(t *testing.T) {
			for _, k := range []string{"LANG", "LC_ALL", "LC_CTYPE"} {
				t.Setenv(k, "")
				os.Unsetenv(k)
			}
			if tc.lang != "" {
				t.Setenv("LANG", tc.lang)
			}
			f := setup(t)
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			c, _, err := websocket.Dial(ctx, f.url(f.do("task:eng-482", "open-terminal").Addr), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer c.CloseNow()
			c.Write(ctx, websocket.MessageText, []byte(`{"cols":80,"rows":24}`))
			c.Write(ctx, websocket.MessageBinary, []byte("echo lang=$LANG.\n"))
			readUntil(t, ctx, c, "lang="+tc.want+".")
		})
	}
}

func TestCloseBeforeStart(t *testing.T) {
	f := setup(t)
	a := f.do("task:eng-482", "open-terminal").Addr
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, f.url(a), nil)
	if err != nil {
		t.Fatal(err)
	}
	if res := f.do(a, "close"); !res.OK {
		t.Fatalf("close = %+v", res)
	}
	if _, _, err := c.Read(ctx); websocket.CloseStatus(err) != websocket.StatusNormalClosure {
		t.Fatalf("after close: %v", err)
	}
}

type fixture struct {
	tree *tree.Tree
	dir  string
	ui   []string
	srv  *httptest.Server
	do   func(target tree.Addr, action string) tree.Result
}

// setup registers terminals on a tree with an active task whose worktree is a temp dir, served over HTTP.
func setup(t *testing.T) *fixture {
	t.Helper()
	t.Setenv("SHELL", "/bin/sh")
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	f := &fixture{tree: tree.New(db)}
	f.dir, _ = filepath.EvalSymlinks(t.TempDir())
	f.tree.Register(tree.Kind{Name: "task", Get: func(context.Context, tree.Addr) (tree.Node, error) {
		return tree.Node{Fields: map[string]any{"status": "active", "worktree": f.dir}}, nil
	}})
	svc := terminals.Register(f.tree, terminals.Options{Publish: func(name string, data any) {
		raw, _ := json.Marshal(data)
		f.ui = append(f.ui, name+" "+string(raw))
	}})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/terminals/{id}/ws", svc.ServeWS)
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	f.do = func(target tree.Addr, action string) tree.Result {
		return f.tree.Do(t.Context(), tree.Actor{Kind: "user"}, []tree.Op{{Target: target, Action: action}})[0]
	}
	return f
}

func (f *fixture) url(a tree.Addr) string {
	return "ws" + strings.TrimPrefix(f.srv.URL, "http") + "/api/terminals/" + a.Path() + "/ws"
}

// readUntil reads output until it contains want.
func readUntil(t *testing.T, ctx context.Context, c *websocket.Conn, want string) {
	t.Helper()
	var got strings.Builder
	for !strings.Contains(got.String(), want) {
		_, p, err := c.Read(ctx)
		if err != nil {
			t.Fatalf("reading for %q: %v; got %q", want, err, got.String())
		}
		got.Write(p)
	}
}
