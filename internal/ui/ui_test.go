package ui_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/projects"
	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/tree"
	"github.com/crashPopeye/layer8/internal/ui"
)

type event struct {
	name string
	data string
}

type env struct {
	t         *testing.T
	tree      *tree.Tree
	svc       *ui.Service
	home      string
	mu        sync.Mutex
	events    []event
	installed []map[string]ui.Installed
}

func newEnv(t *testing.T) *env { return newEnvWith(t, nil) }

func newEnvWith(t *testing.T, client *http.Client) *env {
	home := t.TempDir()
	db, err := store.Open(filepath.Join(home, "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	e := &env{t: t, tree: tree.New(db), home: home}
	projects.Register(e.tree, db, "test")
	e.svc = ui.Register(e.tree, ui.Options{Home: home, Client: client, Publish: func(name string, data any) {
		b, _ := json.Marshal(data)
		e.mu.Lock()
		e.events = append(e.events, event{name, string(b)})
		e.mu.Unlock()
	}, Installed: func(m map[string]ui.Installed) { e.installed = append(e.installed, m) }})
	return e
}

func (e *env) do(target tree.Addr, action string, args string) tree.Result {
	e.t.Helper()
	return e.tree.Do(e.t.Context(), tree.Actor{Kind: "user"}, []tree.Op{{Target: target, Action: action, Args: json.RawMessage(args)}})[0]
}

func (e *env) ok(target tree.Addr, action string, args string) tree.Result {
	e.t.Helper()
	r := e.do(target, action, args)
	if !r.OK {
		e.t.Fatalf("%s %s: %s", target, action, r.Message)
	}
	return r
}

func (e *env) fails(target tree.Addr, action, args, want string) {
	e.t.Helper()
	if r := e.do(target, action, args); r.OK || !strings.Contains(r.Message, want) {
		e.t.Fatalf("%s %s %s = %+v, want an error containing %q", target, action, args, r, want)
	}
}

func (e *env) fields(addr tree.Addr) map[string]any {
	e.t.Helper()
	n, err := e.tree.Get(e.t.Context(), tree.Actor{Kind: "user"}, addr, 0)
	if err != nil {
		e.t.Fatal(err)
	}
	var f map[string]any
	b, _ := json.Marshal(n.Fields)
	json.Unmarshal(b, &f)
	return f
}

func (e *env) last() event {
	e.mu.Lock()
	defer e.mu.Unlock()
	if len(e.events) == 0 {
		e.t.Fatal("no event published")
	}
	return e.events[len(e.events)-1]
}

func TestAppListsTheUINodes(t *testing.T) {
	e := newEnv(t)
	n, err := e.tree.Get(t.Context(), tree.Actor{Kind: "user"}, "app", 1)
	if err != nil {
		t.Fatal(err)
	}
	var got []tree.Addr
	for _, c := range n.Children {
		got = append(got, c.Addr)
	}
	if !slices.Equal(got, []tree.Addr{"ui:layout", "ui:theme", "ui:plugins", "ui:settings", "ui:marketplace"}) {
		t.Fatalf("app children = %v", got)
	}
	if _, err := e.tree.Get(t.Context(), tree.Actor{Kind: "user"}, "ui:nope", 0); err == nil {
		t.Fatal("ui:nope must not exist")
	}
}

func TestLayoutPresets(t *testing.T) {
	e := newEnv(t)
	e.fails("ui:layout", "save-preset", `{"name":"Mine"}`, "not saved a layout")
	e.ok("ui:layout", "save-layout", `{"layout":{"grid":1}}`)
	e.fails("ui:layout", "save-preset", `{"name":"Focus"}`, "built-in")
	e.fails("ui:layout", "save-preset", `{"name":"../x"}`, "letters")
	e.ok("ui:layout", "save-preset", `{"name":"Mine"}`)

	f := e.fields("ui:layout")
	if got, _ := json.Marshal(f["presets"]); string(got) != `["Default","Focus","Review","Wide diff","Mine"]` {
		t.Errorf("presets = %s", got)
	}
	if got, _ := json.Marshal(f["layout"]); string(got) != `{"grid":1}` {
		t.Errorf("layout = %s", got)
	}

	e.ok("ui:layout", "preset", `{"name":"Mine"}`)
	if ev := e.last(); ev.name != "ui" || ev.data != `{"layout":{"grid":1},"name":"Mine","verb":"preset"}` {
		t.Errorf("preset event = %+v", ev)
	}
	e.ok("ui:layout", "preset", `{"name":"Review"}`)
	if ev := e.last(); ev.data != `{"name":"Review","verb":"preset"}` {
		t.Errorf("built-in preset event = %+v", ev)
	}
	e.fails("ui:layout", "preset", `{"name":"Nope"}`, "no preset")
	e.ok("ui:layout", "delete-preset", `{"name":"Mine"}`)
	e.fails("ui:layout", "delete-preset", `{"name":"Mine"}`, "no saved preset")

	data, err := os.ReadFile(filepath.Join(e.home, "ui.json"))
	if err != nil || !strings.Contains(string(data), `"grid": 1`) {
		t.Fatalf("ui.json = %s, %v", data, err)
	}
}

func TestWindowCommands(t *testing.T) {
	e := newEnv(t)
	e.ok("ui:layout", "open-panel", `{"panel":"open-prs","position":"right"}`)
	if ev := e.last(); ev.name != "ui" || ev.data != `{"panel":"open-prs","position":"right","verb":"open-panel"}` {
		t.Errorf("open-panel event = %+v", ev)
	}
	e.fails("ui:layout", "open-panel", `{"panel":"x","position":"top"}`, "must be one of")
	e.ok("ui:layout", "focus", `{"addr":"task:eng-1"}`)
	if ev := e.last(); ev.data != `{"addr":"task:eng-1","verb":"focus"}` {
		t.Errorf("focus event = %+v", ev)
	}
	e.ok("ui:layout", "notify", `{"text":"done"}`)
	if ev := e.last(); ev.name != "toast" || ev.data != `{"level":"info","text":"done"}` {
		t.Errorf("notify event = %+v", ev)
	}
	e.ok("ui:plugins", "reload", `{}`)
	if ev := e.last(); ev.data != `{"verb":"reload-plugins"}` {
		t.Errorf("reload event = %+v", ev)
	}
	e.fails("ui:theme", "open-panel", `{"panel":"x"}`, "not available")
}

func TestThemes(t *testing.T) {
	e := newEnv(t)
	f := e.fields("ui:theme")
	if f["theme"] != "layer8" || f["mode"] != "dark" || f["accent"] != "" {
		t.Fatalf("defaults = %v %v %v", f["theme"], f["mode"], f["accent"])
	}
	if got, _ := json.Marshal(f["builtin"]); string(got) != `["ember","forest","graphite","layer8","ocean"]` {
		t.Errorf("builtin = %s", got)
	}

	e.fails("ui:theme", "set", `{"theme":"nope"}`, "no theme")
	e.fails("ui:theme", "set", `{"mode":"dim"}`, "must be one of")
	e.ok("ui:theme", "set", `{"theme":"ocean","mode":"system"}`)
	e.fails("ui:theme", "set-accent", `{"color":"red"}`, "hex")
	e.ok("ui:theme", "set-accent", `{"color":"#ff0066"}`)

	e.fails("ui:theme", "save", `{"name":"ocean","tokens":{}}`, "built-in")
	e.fails("ui:theme", "save", `{"name":"mine","tokens":{"dark":{"primary":"red;}"}}}`, "not a CSS token")
	e.fails("ui:theme", "save", `{"name":"mine","tokens":{"dusk":{}}}`, "unknown field")
	e.ok("ui:theme", "save", `{"name":"mine","tokens":{"shared":{"radius":"0"},"dark":{"primary":"#123456"}}}`)
	os.WriteFile(filepath.Join(e.home, "themes", "broken.json"), []byte("{"), 0o644)

	f = e.fields("ui:theme")
	if f["theme"] != "mine" || f["mode"] != "system" || f["accent"] != "#ff0066" {
		t.Errorf("after save = %v %v %v", f["theme"], f["mode"], f["accent"])
	}
	if got, _ := json.Marshal(f["themes"].(map[string]any)["mine"]); string(got) != `{"dark":{"primary":"#123456"},"shared":{"radius":"0"}}` {
		t.Errorf("mine = %s", got)
	}
	if _, ok := f["errors"].(map[string]any)["broken"]; !ok {
		t.Errorf("errors = %v", f["errors"])
	}
}

func TestPlugins(t *testing.T) {
	e := newEnv(t)
	dir := filepath.Join(e.home, "plugins")
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "open-prs.js"), []byte("export default () => {}"), 0o644)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644)

	plugins := func() []ui.Plugin { return e.svc.Plugins() }
	if p := plugins(); len(p) != 1 || p[0].ID != "open-prs" || p[0].Name != "open-prs" || p[0].Status != "pending" || p[0].URL != "/api/plugins/open-prs.js" {
		t.Fatalf("plugins = %+v", p)
	}
	e.fails("ui:plugins", "report", `{"plugin":"ghost"}`, "no plugin")
	e.ok("ui:plugins", "report", `{"plugin":"open-prs","panels":["open-prs"]}`)
	if p := plugins()[0]; p.Status != "loaded" || !slices.Equal(p.Panels, []string{"open-prs"}) {
		t.Fatalf("after report = %+v", p)
	}
	if sdk, _ := e.fields("ui:plugins")["sdk"].(string); !strings.Contains(sdk, "registerPanel") {
		t.Errorf("sdk field = %q", sdk)
	}
	const id = "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11"
	os.WriteFile(filepath.Join(dir, id+".js"), []byte("export default 1"), 0o644)
	os.WriteFile(filepath.Join(e.home, "ui.json"), []byte(`{"settings":{"installed":{"`+id+`":{"source":"acme/plugins","version":"1.0.0","name":"acme"}}}}`), 0o644)
	entry := e.fields("ui:plugins")["plugins"].([]any)[0].(map[string]any)
	if entry["id"] != id || entry["name"] != "acme" || entry["url"] != "/api/plugins/"+id+".js" {
		t.Errorf("installed entry = %v", entry)
	}
	os.Remove(filepath.Join(dir, id+".js"))

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	changed := make(chan []tree.Addr, 4)
	e.tree.OnChange = func(addrs []tree.Addr) { changed <- addrs }
	go e.svc.Watch(ctx, 10*time.Millisecond)
	time.Sleep(30 * time.Millisecond)
	os.WriteFile(filepath.Join(dir, "open-prs.js"), []byte("export default function () { throw 1 }"), 0o644)
	select {
	case addrs := <-changed:
		if !slices.Equal(addrs, []tree.Addr{"ui:plugins"}) {
			t.Errorf("changed = %v", addrs)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no change published after editing the plugin")
	}
	if p := plugins()[0]; p.Status != "pending" || p.Error != "" {
		t.Errorf("an edited plugin must drop its old report: %+v", p)
	}
	e.ok("ui:plugins", "report", `{"plugin":"open-prs","error":"boom"}`)
	if p := plugins()[0]; p.Status != "failed" || p.Error != "boom" {
		t.Errorf("failed report = %+v", p)
	}
}

func TestUsedBy(t *testing.T) {
	e := newEnv(t)
	dir := filepath.Join(e.home, "plugins")
	os.MkdirAll(dir, 0o755)
	for _, name := range []string{"triage", "linear-issues", "notes"} {
		os.WriteFile(filepath.Join(dir, name+".js"), []byte("export default () => {}"), 0o644)
	}
	var changed []tree.Addr
	e.tree.OnChange = func(addrs []tree.Addr) { changed = append(changed, addrs...) }
	e.ok("ui:plugins", "report", `{"plugin":"triage","connections":["linear","github"]}`)
	e.ok("ui:plugins", "report", `{"plugin":"linear-issues","connections":["linear"]}`)
	e.ok("ui:plugins", "report", `{"plugin":"notes"}`)
	if got := e.svc.UsedBy("linear"); !slices.Equal(got, []string{"linear-issues", "triage"}) {
		t.Fatalf("UsedBy(linear) = %v", got)
	}
	if got := e.svc.UsedBy("jira"); len(got) != 0 {
		t.Fatalf("UsedBy(jira) = %v", got)
	}
	if !slices.Contains(changed, "connection:github") {
		t.Fatalf("changed = %v, want connection:github", changed)
	}
	changed = nil
	e.ok("ui:plugins", "report", `{"plugin":"triage","connections":["linear"]}`)
	if !slices.Contains(changed, "connection:github") || len(e.svc.UsedBy("github")) != 0 {
		t.Fatalf("dropping github: changed %v, usedBy %v", changed, e.svc.UsedBy("github"))
	}
}

func TestServePlugin(t *testing.T) {
	e := newEnv(t)
	os.MkdirAll(filepath.Join(e.home, "plugins"), 0o755)
	os.WriteFile(filepath.Join(e.home, "plugins", "a.js"), []byte("export default 1"), 0o644)
	os.WriteFile(filepath.Join(e.home, "secret.js"), []byte("nope"), 0o644)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/plugins/{file}", e.svc.ServePlugin)

	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}
	if w := get("/api/plugins/a.js"); w.Code != 200 || w.Body.String() != "export default 1" || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/javascript") {
		t.Errorf("a.js = %d %q %q", w.Code, w.Body, w.Header())
	}
	if w := get("/api/plugins/b.js"); w.Code != 404 {
		t.Errorf("missing plugin = %d", w.Code)
	}
	for _, bad := range []string{"/api/plugins/..%2Fsecret.js", "/api/plugins/a.txt"} {
		if w := get(bad); w.Code == 200 {
			t.Errorf("%s served %q", bad, w.Body)
		}
	}
}

func TestSettings(t *testing.T) {
	e := newEnv(t)
	e.ok("ui:settings", "set-defaults", `{"harness":"claude","model":"opus","effort":"high"}`)
	e.ok("ui:settings", "set-defaults", `{"effort":"","permissionMode":"plan"}`)
	e.fails("ui:settings", "set-defaults", `{"colour":"red"}`, "not a known argument")
	e.ok("ui:settings", "set-defaults", `{"autopilot":"true"}`)
	e.fails("ui:settings", "set-defaults", `{"autopilot":"maybe"}`, "must be one of")
	e.ok("ui:settings", "bind", `{"command":"new-task","key":"⌘⇧M"}`)
	e.ok("ui:settings", "bind", `{"command":"palette","key":"⌘P"}`)
	e.ok("ui:settings", "bind", `{"command":"palette","key":""}`)
	e.fails("ui:settings", "bind", `{"command":"","key":"⌘P"}`, "command is required")

	fields := e.fields("ui:settings")
	delete(fields, "shortcuts")
	delete(fields, "stages")
	delete(fields, "sound")
	delete(fields, "vimKeys")
	delete(fields, "vimEditor")
	delete(fields, "labelMode")
	delete(fields, "pinnedPanels")
	b, _ := json.Marshal(fields)
	want := `{"defaults":{"autopilot":"true","harness":"claude","model":"opus","permissionMode":"plan"},"keys":{"new-task":"⌘⇧M"},"statusBar":null}`
	if string(b) != want {
		t.Fatalf("settings = %s, want %s", b, want)
	}
	data, _ := os.ReadFile(filepath.Join(e.home, "ui.json"))
	if !strings.Contains(string(data), `"new-task": "⌘⇧M"`) || strings.Contains(string(data), "statusBar") {
		t.Fatalf("ui.json = %s", data)
	}
}

func TestStatusBar(t *testing.T) {
	e := newEnv(t)
	statusBar := func() string {
		b, _ := json.Marshal(e.fields("ui:settings")["statusBar"])
		return string(b)
	}
	uiJSON := func() string {
		data, _ := os.ReadFile(filepath.Join(e.home, "ui.json"))
		return string(data)
	}

	e.ok("ui:settings", "set-status-bar", `{"left":["branch"],"right":["usage"]}`)
	if got := statusBar(); got != `{"left":["branch"],"right":["usage"]}` {
		t.Fatalf("statusBar = %s", got)
	}
	if !strings.Contains(uiJSON(), `"statusBar"`) || !strings.Contains(uiJSON(), `"branch"`) {
		t.Fatalf("ui.json = %s", uiJSON())
	}

	e.ok("ui:settings", "set-status-bar", `{"right":["clock"]}`)
	if got := statusBar(); got != `{"left":[],"right":["clock"]}` {
		t.Fatalf("statusBar = %s", got)
	}

	e.fails("ui:settings", "set-status-bar", `{"left":["clock"],"right":["clock"]}`, `segment "clock" is listed twice`)
	e.fails("ui:settings", "set-status-bar", `{"left":[""]}`, "segment id is empty")
	e.fails("ui:settings", "set-status-bar", `{"centre":["clock"]}`, "not a known argument")

	e.ok("ui:settings", "set-status-bar", `{}`)
	if got := statusBar(); got != "null" {
		t.Fatalf("statusBar after reset = %s", got)
	}
	if strings.Contains(uiJSON(), "statusBar") {
		t.Fatalf("ui.json after reset = %s", uiJSON())
	}
}

func TestShortcutRules(t *testing.T) {
	e := newEnv(t)
	rules := func() string {
		b, _ := json.Marshal(e.fields("ui:settings")["shortcuts"])
		return string(b)
	}
	defaults := `[{"label":"{link.label}","on":"task","url":"{link.url}","when":"link"}]`
	if got := rules(); got != defaults {
		t.Fatalf("default rules = %s", got)
	}

	linear := `[{"label":"Linear","on":"task","url":"{link.url}","when":"link.url~linear.app"}]`
	e.ok("ui:settings", "set-shortcuts", `{"shortcuts":`+linear+`}`)
	if got := rules(); got != linear {
		t.Fatalf("rules = %s", got)
	}
	e.ok("ui:settings", "set-shortcuts", `{"shortcuts":[]}`)
	if got := rules(); got != `[]` {
		t.Fatalf("rules after clearing = %s", got)
	}

	e.fails("ui:settings", "set-shortcuts", `{"shortcuts":[{"label":"Nowhere","on":"task"}]}`, "needs a url or a panel")
	e.fails("ui:settings", "set-shortcuts", `{"shortcuts":[{"label":"X","on":"project","url":"u"}]}`, "")

	e.ok("ui:settings", "set-shortcuts", `{}`)
	if got := rules(); got != defaults {
		t.Fatalf("rules after reset = %s", got)
	}
}

func TestStages(t *testing.T) {
	e := newEnv(t)
	stages := func() string {
		b, _ := json.Marshal(e.fields("ui:settings")["stages"])
		return string(b)
	}
	defaults := `["Todo","In progress","In review","Done"]`
	if got := stages(); got != defaults {
		t.Fatalf("default stages = %s", got)
	}

	e.ok("ui:settings", "set-stages", `{"stages":[" Spec ","Build"]}`)
	if got := stages(); got != `["Spec","Build"]` {
		t.Fatalf("stages = %s", got)
	}
	if got := e.svc.Stages(); len(got) != 2 || got[0] != "Spec" {
		t.Fatalf("Stages() = %v", got)
	}

	e.fails("ui:settings", "set-stages", `{"stages":[]}`, "the status list is empty")
	e.fails("ui:settings", "set-stages", `{"stages":["Spec","  "]}`, "status 2 is blank")
	e.fails("ui:settings", "set-stages", `{"stages":["Done","Done "]}`, `status "Done" is listed twice`)

	e.ok("ui:settings", "set-stages", `{}`)
	if got := stages(); got != defaults {
		t.Fatalf("stages after reset = %s", got)
	}
}

func TestSound(t *testing.T) {
	e := newEnv(t)
	sound := func() string {
		b, _ := json.Marshal(e.fields("ui:settings")["sound"])
		return string(b)
	}
	if got := sound(); got != `{"name":"chime","on":true}` {
		t.Fatalf("default sound = %s", got)
	}
	e.ok("ui:settings", "set-sound", `{"on":false}`)
	e.ok("ui:settings", "set-sound", `{"name":"bell"}`)
	if got := sound(); got != `{"name":"bell","on":false}` {
		t.Fatalf("sound = %s", got)
	}
	e.fails("ui:settings", "set-sound", `{"name":"siren"}`, `must be one of "chime", "ding", "pop", "bell"`)
}

func TestVimKeys(t *testing.T) {
	e := newEnv(t)
	vimKeys := func() any { return e.fields("ui:settings")["vimKeys"] }
	if got := vimKeys(); got != true {
		t.Fatalf("default vimKeys = %v", got)
	}
	e.ok("ui:settings", "set-vim-keys", `{"on":false}`)
	if got := vimKeys(); got != false {
		t.Fatalf("vimKeys after off = %v", got)
	}
	e.ok("ui:settings", "set-vim-keys", `{"on":true}`)
	if got := vimKeys(); got != true {
		t.Fatalf("vimKeys after on = %v", got)
	}
	e.fails("ui:settings", "set-vim-keys", `{}`, "on")
}

func TestVimEditor(t *testing.T) {
	e := newEnv(t)
	vimEditor := func() any { return e.fields("ui:settings")["vimEditor"] }
	if got := vimEditor(); got != false {
		t.Fatalf("default vimEditor = %v", got)
	}
	e.ok("ui:settings", "set-vim-editor", `{"on":true}`)
	if got := vimEditor(); got != true {
		t.Fatalf("vimEditor after on = %v", got)
	}
	e.ok("ui:settings", "set-vim-editor", `{"on":false}`)
	if got := vimEditor(); got != false {
		t.Fatalf("vimEditor after off = %v", got)
	}
	e.fails("ui:settings", "set-vim-editor", `{}`, "on")
}

func TestLabelMode(t *testing.T) {
	e := newEnv(t)
	labelMode := func() any { return e.fields("ui:settings")["labelMode"] }
	if got := labelMode(); got != false {
		t.Fatalf("default labelMode = %v", got)
	}
	e.ok("ui:settings", "set-label-mode", `{"on":true}`)
	if got := labelMode(); got != true {
		t.Fatalf("labelMode after on = %v", got)
	}
	e.ok("ui:settings", "set-label-mode", `{"on":false}`)
	if got := labelMode(); got != false {
		t.Fatalf("labelMode after off = %v", got)
	}
	e.fails("ui:settings", "set-label-mode", `{}`, "on")
}

func TestPinPanel(t *testing.T) {
	e := newEnv(t)
	want := func(want string) {
		t.Helper()
		if got, _ := json.Marshal(e.fields("ui:settings")["pinnedPanels"]); string(got) != want {
			t.Fatalf("pinnedPanels = %s, want %s", got, want)
		}
	}
	uiJSON := func() string {
		data, _ := os.ReadFile(filepath.Join(e.home, "ui.json"))
		return string(data)
	}

	want("null")
	e.ok("ui:settings", "pin-panel", `{"panel":"pr","on":true}`)
	e.ok("ui:settings", "pin-panel", `{"panel":"linear-browser","on":true}`)
	e.ok("ui:settings", "pin-panel", `{"panel":"pr","on":true}`)
	want(`["pr","linear-browser"]`)
	if !strings.Contains(uiJSON(), `"pinnedPanels"`) {
		t.Fatalf("ui.json = %s", uiJSON())
	}

	e.ok("ui:settings", "pin-panel", `{"panel":"files","on":false}`)
	e.ok("ui:settings", "pin-panel", `{"panel":"pr","on":false}`)
	want(`["linear-browser"]`)

	e.fails("ui:settings", "pin-panel", `{"panel":"","on":true}`, "panel")
	e.fails("ui:settings", "pin-panel", `{"panel":"pr"}`, "on")
	want(`["linear-browser"]`)

	e.ok("ui:settings", "pin-panel", `{"panel":"linear-browser","on":false}`)
	if strings.Contains(uiJSON(), "pinnedPanels") {
		t.Fatalf("ui.json after the last unpin = %s", uiJSON())
	}
}
