package terminals_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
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
	t.Setenv("SHELL", "/bin/sh")
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	dir, _ := filepath.EvalSymlinks(t.TempDir())
	tr := tree.New(db)
	tr.Register(tree.Kind{Name: "task", Get: func(context.Context, tree.Addr) (tree.Node, error) {
		return tree.Node{Fields: map[string]any{"status": "active", "worktree": dir}}, nil
	}})
	var ui []string
	svc := terminals.Register(tr, terminals.Options{Publish: func(name string, data any) {
		raw, _ := json.Marshal(data)
		ui = append(ui, name+" "+string(raw))
	}})
	do := func(target tree.Addr, action string) tree.Result {
		return tr.Do(t.Context(), tree.Actor{Kind: "user"}, []tree.Op{{Target: target, Action: action}})[0]
	}

	r := do("task:eng-482", "open-terminal")
	if !r.OK || r.Addr.Kind() != "terminal" {
		t.Fatalf("open-terminal = %+v", r)
	}
	if len(ui) != 1 || ui[0] != `ui {"addr":"`+string(r.Addr)+`","verb":"focus"}` {
		t.Fatalf("ui events = %v", ui)
	}
	task, _ := tr.Get(t.Context(), tree.Actor{Kind: "user"}, "task:eng-482", 1)
	if len(task.Children) != 1 || task.Children[0].Addr != r.Addr || task.Children[0].Status != "running" {
		t.Fatalf("task children = %+v", task.Children)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/terminals/{id}/ws", svc.ServeWS)
	srv := httptest.NewServer(mux)
	defer srv.Close()
	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/api/terminals/" + r.Addr.Path() + "/ws"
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
