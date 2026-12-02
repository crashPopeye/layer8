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

const (
	acmeID  = "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11"
	otherID = "0b9d4e2c-7a15-4f3e-8c61-5d2a9e7f4b30"
)

func newMarket(t *testing.T) (*env, *market, string) {
	m := &market{files: map[string]string{}}
	ts := httptest.NewTLSServer(m)
	t.Cleanup(ts.Close)
	return newEnvWith(t, ts.Client()), m, ts.URL + "/acme/layer8-plugins.json"
}

func indexJSON(plugins ...any) string {
	b, _ := json.Marshal(map[string]any{"name": "Acme", "plugins": plugins})
	return string(b)
}

func TestMarketplaceInstallUpdateUninstall(t *testing.T) {
	e, m, src := newMarket(t)
	m.set("/acme/layer8-plugins.json", indexJSON(map[string]string{"id": acmeID, "name": "acme", "description": "Acme issues", "version": "1.0.0", "file": "plugins/acme.js"}))
	m.set("/acme/plugins/acme.js", "export default 1")
	file := filepath.Join(e.home, "plugins", acmeID+".js")

	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src))
	e.fails("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src), "already added")
	f := e.fields("ui:marketplace")
	if s := f["sources"].([]any)[0].(map[string]any); s["name"] != "Acme" || s["error"] != "" {
		t.Fatalf("sources = %v", f["sources"])
	}
	if p := f["plugins"].([]any)[0].(map[string]any); p["id"] != acmeID || p["name"] != "acme" || p["installed"] != false {
		t.Fatalf("plugins = %v", f["plugins"])
	}

	args := fmt.Sprintf(`{"source":%q,"id":%q}`, src, acmeID)
	e.ok("ui:marketplace", "install", args)
	if b, _ := os.ReadFile(file); string(b) != "export default 1" {
		t.Fatalf("installed file = %q", b)
	}
	if p := e.svc.Plugins(); len(p) != 1 || p[0].ID != acmeID || p[0].Name != "acme" {
		t.Fatalf("plugins folder = %+v", p)
	}

	m.set("/acme/layer8-plugins.json", indexJSON(map[string]string{"id": acmeID, "name": "acme", "version": "1.1.0", "file": "plugins/acme.js"}))
	m.set("/acme/plugins/acme.js", "export default 2")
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

	e.ok("ui:marketplace", "uninstall", fmt.Sprintf(`{"id":%q}`, acmeID))
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("file still there: %v", err)
	}
	e.fails("ui:marketplace", "uninstall", fmt.Sprintf(`{"id":%q}`, acmeID), "no plugin")
	e.ok("ui:marketplace", "remove-source", fmt.Sprintf(`{"source":%q}`, src))
	if s := e.fields("ui:marketplace")["sources"].([]any); len(s) != 0 {
		t.Fatalf("sources after remove = %v", s)
	}
}

func TestMarketplaceRejects(t *testing.T) {
	e, m, src := newMarket(t)
	e.fails("ui:marketplace", "add-source", `{"source":"not a source"}`, "must be owner/repo")
	e.fails("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src), "404")

	insecure := func(field string) map[string]any {
		c := connection()
		if field == "api" {
			c["api"] = "http://api.acme.test"
		} else {
			c["oauth"].(map[string]any)[field] = "http://acme.test/" + field
		}
		return c
	}
	noClient := connection()
	noClient["oauth"].(map[string]any)["clientId"] = ""
	listed := func(id, name, file string, conn map[string]any) map[string]any {
		return map[string]any{"id": id, "name": name, "file": file, "connection": conn}
	}
	m.set("/acme/layer8-plugins.json", indexJSON(
		listed("10000000-0000-4000-8000-000000000001", "../x", "x.js", nil),
		listed("10000000-0000-4000-8000-000000000002", "plain", "http://example.com/plain.js", nil),
		listed("10000000-0000-4000-8000-000000000003", "huge", "huge.js", nil),
		listed("10000000-0000-4000-8000-000000000004", "mine", "mine.js", nil),
		listed("NOT-A-UUID", "upper", "ok.js", nil),
		listed("", "noid", "ok.js", nil),
		listed("20000000-0000-4000-8000-000000000001", "api", "ok.js", insecure("api")),
		listed("20000000-0000-4000-8000-000000000002", "authorize", "ok.js", insecure("authorizeUrl")),
		listed("20000000-0000-4000-8000-000000000003", "token", "ok.js", insecure("tokenUrl")),
		listed("20000000-0000-4000-8000-000000000004", "revoke", "ok.js", insecure("revokeUrl")),
		listed("20000000-0000-4000-8000-000000000005", "client", "ok.js", noClient),
	))
	m.set("/acme/huge.js", strings.Repeat("x", 1<<20+1))
	m.set("/acme/mine.js", "export default 'theirs'")
	m.set("/acme/ok.js", "export default 1")
	mine := filepath.Join(e.home, "plugins", "10000000-0000-4000-8000-000000000004.js")
	os.MkdirAll(filepath.Dir(mine), 0o755)
	os.WriteFile(mine, []byte("export default 'mine'"), 0o644)
	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, src))

	for id, want := range map[string]string{
		"10000000-0000-4000-8000-000000000001": "lowercase",
		"10000000-0000-4000-8000-000000000002": "https",
		"10000000-0000-4000-8000-000000000003": "larger than 1 MB",
		"10000000-0000-4000-8000-000000000004": "already in the plugins folder",
		"NOT-A-UUID":                           "lowercase UUID",
		"":                                     "lowercase UUID",
		"20000000-0000-4000-8000-000000000001": "api",
		"20000000-0000-4000-8000-000000000002": "authorizeUrl",
		"20000000-0000-4000-8000-000000000003": "tokenUrl",
		"20000000-0000-4000-8000-000000000004": "revokeUrl",
		"20000000-0000-4000-8000-000000000005": "clientId",
		"ghost":                                "lists no plugin",
	} {
		e.fails("ui:marketplace", "install", fmt.Sprintf(`{"source":%q,"id":%q}`, src, id), want)
	}
	if b, _ := os.ReadFile(mine); string(b) != "export default 'mine'" {
		t.Fatalf("local plugin overwritten: %q", b)
	}
	if p := e.svc.Plugins(); len(p) != 1 {
		t.Fatalf("rejected plugins were written: %+v", p)
	}
	e.fails("ui:marketplace", "uninstall", `{"id":"10000000-0000-4000-8000-000000000004"}`, "no plugin")
}

func connection() map[string]any {
	return map[string]any{"title": "Acme", "api": "https://api.acme.test", "oauth": map[string]any{
		"clientId": "acme-client", "authorizeUrl": "https://acme.test/oauth/authorize",
		"tokenUrl": "https://api.acme.test/oauth/token", "revokeUrl": "https://api.acme.test/oauth/revoke", "scopes": "read",
	}}
}

func TestMarketplaceKeysInstallsByID(t *testing.T) {
	m := &market{files: map[string]string{}}
	ts := httptest.NewTLSServer(m)
	t.Cleanup(ts.Close)
	e := newEnvWith(t, ts.Client())
	srcA, srcB := ts.URL+"/a/layer8-plugins.json", ts.URL+"/b/layer8-plugins.json"
	m.set("/a/layer8-plugins.json", indexJSON(map[string]any{"id": acmeID, "name": "acme", "version": "1.3.0", "file": "acme.js", "connection": connection()}))
	m.set("/a/acme.js", "export default 'a'")
	m.set("/b/layer8-plugins.json", indexJSON(
		map[string]any{"id": otherID, "name": "acme", "version": "0.1.0", "file": "acme.js"},
		map[string]any{"id": acmeID, "name": "copycat", "version": "9.0.0", "file": "acme.js"},
	))
	m.set("/b/acme.js", "export default 'b'")
	legacy := filepath.Join(e.home, "plugins", "acme.js")
	os.MkdirAll(filepath.Dir(legacy), 0o755)
	os.WriteFile(legacy, []byte("export default 'old'"), 0o644)
	os.WriteFile(filepath.Join(e.home, "ui.json"), []byte(fmt.Sprintf(`{"settings":{"installed":{"acme":{"source":%q,"version":"1.0.0"}}}}`, srcA)), 0o644)
	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, srcA))
	e.ok("ui:marketplace", "add-source", fmt.Sprintf(`{"source":%q}`, srcB))

	e.ok("ui:marketplace", "install", fmt.Sprintf(`{"source":%q,"id":%q}`, srcA, acmeID))
	if _, err := os.Stat(legacy); !os.IsNotExist(err) {
		t.Fatalf("legacy file still there: %v", err)
	}
	inst := e.installed[len(e.installed)-1]
	if _, ok := inst["acme"]; ok || len(inst) != 1 {
		t.Fatalf("installed = %+v, want only %s", inst, acmeID)
	}
	if a := inst[acmeID]; a.Name != "acme" || a.Version != "1.3.0" || a.Connection == nil || a.Connection.Title != "Acme" || a.Connection.OAuth.ClientID != "acme-client" {
		t.Fatalf("installed[%s] = %+v", acmeID, a)
	}
	if fromDisk, _ := e.svc.InstalledPlugins(); fromDisk[acmeID].Connection == nil {
		t.Fatalf("ui.json lost the connection: %+v", fromDisk)
	}

	e.ok("ui:marketplace", "install", fmt.Sprintf(`{"source":%q,"id":%q}`, srcB, otherID))
	e.fails("ui:marketplace", "install", fmt.Sprintf(`{"source":%q,"id":%q}`, srcB, acmeID), "already installed from")
	p := e.svc.Plugins()
	if len(p) != 2 || p[0].Name != "acme" || p[1].Name != "acme" {
		t.Fatalf("plugins = %+v, want two named acme", p)
	}
	if b, _ := os.ReadFile(filepath.Join(e.home, "plugins", acmeID+".js")); string(b) != "export default 'a'" {
		t.Fatalf("%s.js = %q", acmeID, b)
	}

	e.ok("ui:marketplace", "uninstall", fmt.Sprintf(`{"id":%q}`, acmeID))
	if inst := e.installed[len(e.installed)-1]; len(inst) != 1 || inst[otherID].Source != srcB {
		t.Fatalf("after uninstall = %+v", inst)
	}
	if _, err := os.Stat(filepath.Join(e.home, "plugins", acmeID+".js")); !os.IsNotExist(err) {
		t.Fatalf("file still there: %v", err)
	}
}
