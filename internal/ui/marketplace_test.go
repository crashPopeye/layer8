package ui_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

type market struct {
	mu    sync.Mutex
	files map[string]string
}

func (m *market) set(path, body string) {
	m.mu.Lock()
	m.files[path] = body
	m.mu.Unlock()
}

func (m *market) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	body, ok := m.files[r.URL.Path]
	m.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	fmt.Fprint(w, body)
}

func newMarket(t *testing.T) (*env, *market, string) {
	m := &market{files: map[string]string{}}
	ts := httptest.NewTLSServer(m)
	t.Cleanup(ts.Close)
	return newEnvWith(t, ts.Client()), m, ts.URL + "/acme/layer8-plugins.json"
}

func indexJSON(plugins ...map[string]string) string {
	b, _ := json.Marshal(map[string]any{"name": "Acme", "plugins": plugins})
	return string(b)
}

func TestMarketplaceInstallUpdateUninstall(t *testing.T) {
	e, m, src := newMarket(t)
	m.set("/acme/layer8-plugins.json", indexJSON(map[string]string{"name": "linear", "description": "Linear issues", "version": "1.0.0", "file": "plugins/linear.js"}))
	m.set("/acme/plugins/linear.js", "export default 1")
	file := filepath.Join(e.home, "plugins", "linear.js")

	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src))
	e.fails("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src), "already added")
	f := e.fields("ui:marketplace")
	if s := f["sources"].([]any)[0].(map[string]any); s["name"] != "Acme" || s["error"] != "" {
		t.Fatalf("sources = %v", f["sources"])
	}
	if p := f["plugins"].([]any)[0].(map[string]any); p["name"] != "linear" || p["installed"] != false {
		t.Fatalf("plugins = %v", f["plugins"])
	}

	args := fmt.Sprintf(`{"source":%q,"name":"linear"}`, src)
	e.ok("ui:marketplace", "install", args)
	if b, _ := os.ReadFile(file); string(b) != "export default 1" {
		t.Fatalf("installed file = %q", b)
	}
	if p := e.svc.Plugins(); len(p) != 1 || p[0].Name != "linear" {
		t.Fatalf("plugins folder = %+v", p)
	}

	m.set("/acme/layer8-plugins.json", indexJSON(map[string]string{"name": "linear", "version": "1.1.0", "file": "plugins/linear.js"}))
	m.set("/acme/plugins/linear.js", "export default 2")
	e.ok("ui:marketplace", "refresh", `{}`)
	p := e.fields("ui:marketplace")["plugins"].([]any)[0].(map[string]any)
	if p["version"] != "1.1.0" || p["installedVersion"] != "1.0.0" || p["installed"] != true {
		t.Fatalf("after refresh = %v", p)
	}
	e.ok("ui:marketplace", "install", args)
	if b, _ := os.ReadFile(file); string(b) != "export default 2" {
		t.Fatalf("updated file = %q", b)
	}
	if p := e.fields("ui:marketplace")["plugins"].([]any)[0].(map[string]any); p["installedVersion"] != "1.1.0" {
		t.Fatalf("after update = %v", p)
	}

	e.ok("ui:marketplace", "uninstall", `{"name":"linear"}`)
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("file still there: %v", err)
	}
	e.fails("ui:marketplace", "uninstall", `{"name":"linear"}`, "no plugin")
	e.ok("ui:marketplace", "remove-source", fmt.Sprintf(`{"source":%q}`, src))
	if s := e.fields("ui:marketplace")["sources"].([]any); len(s) != 0 {
		t.Fatalf("sources after remove = %v", s)
	}
}

func TestMarketplaceRejects(t *testing.T) {
	e, m, src := newMarket(t)
	e.fails("ui:marketplace", "add-source", `{"source":"not a source"}`, "must be owner/repo")
	e.fails("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src), "404")

	m.set("/acme/layer8-plugins.json", indexJSON(
		map[string]string{"name": "../x", "file": "x.js"},
		map[string]string{"name": "plain", "file": "http://example.com/plain.js"},
		map[string]string{"name": "huge", "file": "huge.js"},
		map[string]string{"name": "mine", "file": "mine.js"},
	))
	m.set("/acme/huge.js", strings.Repeat("x", 1<<20+1))
	m.set("/acme/mine.js", "export default 'theirs'")
	os.MkdirAll(filepath.Join(e.home, "plugins"), 0o755)
	os.WriteFile(filepath.Join(e.home, "plugins", "mine.js"), []byte("export default 'mine'"), 0o644)
	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src))

	for name, want := range map[string]string{"../x": "lowercase", "plain": "https", "huge": "larger than 1 MB", "mine": "already in the plugins folder", "ghost": "lists no plugin"} {
		e.fails("ui:marketplace", "install", fmt.Sprintf(`{"source":%q,"name":%q}`, src, name), want)
	}
	if b, _ := os.ReadFile(filepath.Join(e.home, "plugins", "mine.js")); string(b) != "export default 'mine'" {
		t.Fatalf("local plugin overwritten: %q", b)
	}
	e.fails("ui:marketplace", "uninstall", `{"name":"mine"}`, "no plugin")
}
