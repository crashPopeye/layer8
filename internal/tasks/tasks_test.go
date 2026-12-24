package tasks_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/config"
	"github.com/crashPopeye/layer8/internal/gitx"
	"github.com/crashPopeye/layer8/internal/projects"
	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/tasks"
	"github.com/crashPopeye/layer8/internal/tree"
)

type env struct {
	t      *testing.T
	tree   *tree.Tree
	db     *sql.DB
	svc    *tasks.Service
	home   string
	repo   string
	opened [][]string
}

// gitRepo creates a repository on branch trunk with one commit and returns its resolved path.
func gitRepo(t *testing.T, name string) string {
	t.Helper()
	dir, _ := filepath.EvalSymlinks(t.TempDir())
	dir = filepath.Join(dir, name)
	git(t, "", "init", "-q", "-b", "trunk", dir)
	git(t, dir, "commit", "-q", "--allow-empty", "-m", "init")
	return dir
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	if dir != "" {
		args = append([]string{"-C", dir}, args...)
	}
	out, err := gitx.Run(t.Context(), ".", append([]string{"-c", "user.name=t", "-c", "user.email=t@t"}, args...)...)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func newEnv(t *testing.T) *env {
	t.Helper()
	return newEnvWith(t, tasks.Options{})
}

func newEnvWith(t *testing.T, o tasks.Options) *env {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	e := &env{t: t, tree: tree.New(db), db: db, home: t.TempDir(), repo: gitRepo(t, "api-gateway")}
	projects.Register(e.tree, db, "test")
	o.Home = e.home
	o.Apps = config.Apps{Terminal: "iTerm", Editor: "Cursor"}
	o.Open = func(_ context.Context, args ...string) error { e.opened = append(e.opened, args); return nil }
	e.svc = tasks.Register(e.tree, db, o)
	e.ok("app", "add-project", `{"path":"`+e.repo+`"}`)
	return e
}

func (e *env) do(target tree.Addr, action, args string) tree.Result {
	e.t.Helper()
	return e.tree.Do(e.t.Context(), tree.Actor{Kind: "user"}, []tree.Op{{Target: target, Action: action, Args: json.RawMessage(args)}})[0]
}

func (e *env) ok(target tree.Addr, action, args string) tree.Result {
	e.t.Helper()
	r := e.do(target, action, args)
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

func names(n tree.Node) string {
	var out []string
	for _, a := range n.Actions {
		out = append(out, a.Name)
	}
	return strings.Join(out, " ")
}

func TestTaskLifecycle(t *testing.T) {
	e := newEnv(t)

	r := e.ok("project:api-gateway", "create-task", `{"title":"Rate-limit uploads","slug":"ENG-482"}`)
	if r.Addr != "task:eng-482" {
		t.Fatalf("addr = %q", r.Addr)
	}
	root := e.get("task:eng-482")
	wt := filepath.Join(e.home, "worktrees", "api-gateway", "eng-482")
	if root.Fields["worktree"] != wt || root.Fields["branch"] != "eng-482" || root.Fields["base"] != "trunk" || root.Fields["status"] != "active" {
		t.Fatalf("fields = %v", root.Fields)
	}
	if got := git(t, wt, "rev-parse", "--abbrev-ref", "HEAD"); got != "eng-482" {
		t.Fatalf("worktree branch = %q", got)
	}
	if _, err := os.Stat(filepath.Join(e.home, "tasks", "eng-482")); err != nil {
		t.Fatal("artifacts folder missing")
	}
	if got := names(root); got != "create-subtask done archive remove open open-folder rename set-link move set-stage add-shortcut" {
		t.Fatalf("actions = %q", got)
	}
	if p := e.get("project:api-gateway"); len(p.Children) != 1 || p.Children[0].Addr != "task:eng-482" || !slices.ContainsFunc(p.Actions, func(a tree.Action) bool { return a.Name == "create-task" }) {
		t.Fatalf("project = %+v", p)
	}

	if r := e.do("project:api-gateway", "create-task", `{"title":"again","slug":"eng-482"}`); r.OK || !strings.Contains(r.Message, "already exists") {
		t.Fatalf("duplicate slug: %+v", r)
	}
	generated := []struct{ title, re string }{
		{"Fix: the bug!", `^task:fix-the-bug-[a-z0-9]{4}$`},
		{"fix the bug", `^task:fix-the-bug-[a-z0-9]{4}$`},
		{"Supercalifragilistic expialidocious words", `^task:supercalifragilistic-expialidocious-[a-z0-9]{4}$`},
		{"!!!", `^task:task-[a-z0-9]{4}$`},
	}
	seen := map[tree.Addr]bool{}
	for _, g := range generated {
		r := e.ok("project:api-gateway", "create-task", `{"title":"`+g.title+`"}`)
		if !regexp.MustCompile(g.re).MatchString(string(r.Addr)) || seen[r.Addr] {
			t.Fatalf("generated slug for %q = %q", g.title, r.Addr)
		}
		seen[r.Addr] = true
	}

	git(t, wt, "commit", "-q", "--allow-empty", "-m", "root work")
	e.ok("task:eng-482", "create-subtask", `{"name":"pr1-store"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"PR2 middleware","base":"pr1-store"}`)
	t1, err := e.svc.Lookup(t.Context(), "task:eng-482/pr1-store")
	if err != nil {
		t.Fatal(err)
	}
	if t1.Slug != "eng-482--pr1-store" || t1.Branch != "eng-482-pr1-store" || t1.Base != "eng-482" || t1.Root() != "eng-482" || t1.Artifacts != filepath.Join(e.home, "tasks", "eng-482") {
		t.Fatalf("pr1 = %+v", t1)
	}
	if git(t, t1.Worktree, "rev-parse", "HEAD") != git(t, wt, "rev-parse", "HEAD") {
		t.Fatal("sub-task is not stacked on its parent's head")
	}
	pr2 := e.get("task:eng-482/pr2-middleware")
	if pr2.Fields["base"] != "eng-482-pr1-store" || pr2.Fields["parent"] != tree.Addr("task:eng-482") {
		t.Fatalf("pr2 = %v", pr2.Fields)
	}
	if kids := e.get("task:eng-482").Children; len(kids) != 2 || kids[1].Addr != "task:eng-482/pr2-middleware" {
		t.Fatalf("children = %+v", kids)
	}

	e.ok("task:eng-482/pr1-store", "open", `{"target":"editor"}`)
	e.ok("task:eng-482/pr1-store", "open", `{"target":"finder"}`)
	e.ok("task:eng-482/pr1-store", "open-folder", `{"target":"terminal"}`)
	if want := [][]string{{"-a", "Cursor", t1.Worktree}, {t1.Worktree}, {"-a", "iTerm", t1.Artifacts}}; !slices.EqualFunc(e.opened, want, slices.Equal) {
		t.Fatalf("opened = %v", e.opened)
	}

	e.ok("task:eng-482/pr1-store", "done", "")
	if got := names(e.get("task:eng-482/pr1-store")); got != "reopen archive remove open open-folder rename set-link move set-stage add-shortcut" {
		t.Fatalf("done actions = %q", got)
	}
	r = e.ok("task:eng-482", "archive", "")
	if !strings.Contains(r.Message, "archived 3 task(s)") {
		t.Fatalf("archive = %q", r.Message)
	}
	if got, _ := json.Marshal(r.Data); string(got) != `{"archived":[{"addr":"task:eng-482","status":"active"},{"addr":"task:eng-482/pr1-store","status":"done"},{"addr":"task:eng-482/pr2-middleware","status":"active"}]}` {
		t.Fatalf("archive data = %s", got)
	}
	for _, dir := range []string{wt, t1.Worktree} {
		if _, err := os.Stat(dir); !os.IsNotExist(err) {
			t.Fatalf("worktree %s still on disk", dir)
		}
	}
	if git(t, e.repo, "branch", "--list", "eng-482-pr1-store") == "" {
		t.Fatal("archive must keep branches")
	}
	if got := names(e.get("task:eng-482/pr2-middleware")); got != "reopen remove" {
		t.Fatalf("archived actions = %q", got)
	}

	e.ok("task:eng-482", "reopen", "")
	if git(t, wt, "rev-parse", "--abbrev-ref", "HEAD") != "eng-482" || e.get("task:eng-482").Fields["status"] != "active" {
		t.Fatal("reopen did not restore the worktree")
	}
}

func TestRemoveDeletesTheTreeOfATask(t *testing.T) {
	e := newEnv(t)
	for _, slug := range []string{"eng-1", "eng-10"} {
		e.ok("project:api-gateway", "create-task", `{"title":"Task","slug":"`+slug+`"}`)
		e.ok(tree.Addr("task:"+slug), "create-subtask", `{"name":"pr1"}`)
		e.ok(tree.Addr("task:"+slug), "create-subtask", `{"name":"pr2"}`)
	}
	e.ok("task:eng-1/pr1", "create-subtask", `{"name":"deep"}`)
	e.ok("task:eng-1/pr2", "archive", "")
	e.ok("artifact:eng-1/plan.md", "write", `{"content":"kept"}`)
	if _, err := e.db.Exec(`
		INSERT INTO sessions (id, id8, task_id, harness, title, created_by) SELECT slug, slug, id, 'claude', 'S', 'user' FROM tasks;
		INSERT INTO session_events (session_id, type, data) SELECT id, 'text', '{}' FROM sessions;
		INSERT INTO approvals (session_id, request) SELECT id, '{}' FROM sessions;
		INSERT INTO workflow_runs (task_id, workflow, steps, status, created_by) SELECT id, 'w', '[]', 'done', 'user' FROM tasks;
		INSERT INTO task_prs (task_id, url, pr) SELECT id, 'u/1', '{"number":1,"url":"u/1"}' FROM tasks;
		INSERT INTO artifact_sessions (task_id, path, session_id) SELECT root_id, 'plan.md', slug FROM tasks;
		INSERT INTO comments (id8, task_id, target, path, body, author) SELECT slug, id, 'diff', 'a.go', 'b', 'user' FROM tasks`); err != nil {
		t.Fatal(err)
	}
	assertLeft := func(want int) {
		t.Helper()
		for _, table := range []string{"tasks", "sessions", "session_events", "approvals", "workflow_runs", "comments", "task_prs", "artifact_sessions"} {
			var n int
			if err := e.db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&n); err != nil || n != want {
				t.Fatalf("%s has %d rows, want %d (%v)", table, n, want, err)
			}
		}
	}
	assertLeft(7)
	worktree := func(slug string) string { return filepath.Join(e.home, "worktrees", "api-gateway", slug) }
	os.WriteFile(filepath.Join(worktree("eng-1--pr1"), "draft.go"), []byte("uncommitted"), 0o644)

	e.ok("task:eng-1/pr1", "remove", "")
	assertLeft(5)
	if kids := e.get("task:eng-1").Children; len(kids) != 2 || kids[0].Addr != "task:eng-1/pr2" {
		t.Fatalf("children after removing a sub-task = %+v", kids)
	}

	if _, err := e.db.Exec(`INSERT INTO artifact_sessions (task_id, path, session_id) SELECT id, 'brief.md', 'eng-10' FROM tasks WHERE slug = 'eng-1'`); err != nil {
		t.Fatal(err)
	}
	r := e.ok("task:eng-1", "remove", "")
	if got, _ := json.Marshal(r.Data); string(got) != `{"removed":["task:eng-1","task:eng-1/pr2"]}` {
		t.Fatalf("remove data = %s", got)
	}
	assertLeft(3)
	if kids := e.get("project:api-gateway").Children; len(kids) != 1 || kids[0].Addr != "task:eng-10" {
		t.Fatalf("project children = %+v", kids)
	}

	trees := git(t, e.repo, "worktree", "list")
	for _, slug := range []string{"eng-1", "eng-1--pr1", "eng-1--pr1--deep", "eng-1--pr2"} {
		if _, err := os.Stat(worktree(slug)); !os.IsNotExist(err) || strings.Contains(trees, worktree(slug)+" ") {
			t.Fatalf("worktree of %s is left (%v):\n%s", slug, err, trees)
		}
	}
	if _, err := os.Stat(worktree("eng-10--pr1")); err != nil {
		t.Fatal("remove touched another task's worktree")
	}
	for _, branch := range []string{"eng-1", "eng-1-pr1", "eng-1-pr1-deep", "eng-1-pr2"} {
		if git(t, e.repo, "branch", "--list", branch) == "" {
			t.Fatalf("remove must keep branch %s", branch)
		}
	}
	if b, _ := os.ReadFile(filepath.Join(e.home, "tasks", "eng-1", "plan.md")); string(b) != "kept" {
		t.Fatal("remove must keep artifacts")
	}
}

func TestRemoveProjectArchivesLiveTasks(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Live","slug":"live"}`)
	e.ok("task:live", "create-subtask", `{"name":"pr1"}`)
	e.ok("project:api-gateway", "create-task", `{"title":"Finished","slug":"finished"}`)
	e.ok("task:finished", "done", "")
	live := e.get("task:live/pr1").Fields["worktree"].(string)

	e.ok("project:api-gateway", "remove", "")

	for _, addr := range []tree.Addr{"task:live", "task:live/pr1", "task:finished"} {
		n := e.get(addr)
		if n.Fields["status"] != "archived" || n.Fields["project"] != "app" {
			t.Fatalf("%s = %v", addr, n.Fields)
		}
	}
	if _, err := os.Stat(live); !os.IsNotExist(err) {
		t.Fatal("remove must drop the worktrees of live tasks")
	}
	if git(t, e.repo, "branch", "--list", "live-pr1") == "" {
		t.Fatal("remove must keep branches")
	}
}

func TestRemoveProjectUnlinksArchivedTasks(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Old","slug":"old"}`)
	e.ok("task:old", "create-subtask", `{"name":"pr1"}`)
	e.ok("task:old", "archive", "")
	artifacts := e.get("task:old").Fields["artifacts"].(string)
	os.WriteFile(filepath.Join(artifacts, "notes.md"), []byte("kept"), 0o644)

	e.ok("project:api-gateway", "remove", "")

	old := e.get("task:old")
	if old.Fields["status"] != "archived" || old.Fields["parent"] != tree.Addr("app") || old.Title != "Old" {
		t.Fatalf("old = %v", old.Fields)
	}
	if got := names(old); got != "remove" {
		t.Fatalf("project-less archived task actions = %q", got)
	}
	if e.get("task:old/pr1").Fields["parent"] != tree.Addr("task:old") {
		t.Fatal("sub-task lost its parent")
	}
	var roots []tree.Addr
	for _, c := range e.get("app").Children {
		if c.Kind == "task" {
			roots = append(roots, c.Addr)
		}
	}
	if !slices.Equal(roots, []tree.Addr{"task:old"}) {
		t.Fatalf("app tasks = %v", roots)
	}
	if b, _ := os.ReadFile(filepath.Join(artifacts, "notes.md")); string(b) != "kept" {
		t.Fatal("remove must keep artifacts")
	}
	e.ok("app", "add-project", `{"path":"`+e.repo+`"}`)
	if kids := e.get("project:api-gateway").Children; len(kids) != 0 {
		t.Fatalf("re-added project children = %+v", kids)
	}
	e.ok("task:old", "remove", "")
	if slices.ContainsFunc(e.get("app").Children, func(c tree.Summary) bool { return c.Kind == "task" }) {
		t.Fatal("an archived task without a project was not removed")
	}
}

func TestArtifacts(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"t","slug":"eng-1"}`)
	e.ok("task:eng-1", "create-subtask", `{"name":"pr1"}`)

	ghost := e.get("artifact:eng-1/notes/05-plan.md")
	if ghost.Fields["exists"] != false || names(ghost) != "write" {
		t.Fatalf("missing artifact = %+v", ghost)
	}
	e.ok("artifact:eng-1/notes/05-plan.md", "write", `{"content":"# Plan"}`)
	e.ok("artifact:eng-1/01-ticket.md", "write", `{"content":"ticket"}`)
	os.WriteFile(filepath.Join(e.home, "tasks", "eng-1", ".hidden"), []byte("x"), 0o644)

	a := e.get("artifact:eng-1/notes/05-plan.md")
	if a.Fields["size"] != int64(6) || a.Fields["type"] != "text/markdown" || names(a) != "write delete reveal" {
		t.Fatalf("artifact = %+v", a)
	}
	e.ok(a.Addr, "reveal", "")
	if want := []string{"-R", a.Fields["path"].(string)}; len(e.opened) != 1 || !slices.Equal(e.opened[0], want) {
		t.Fatalf("opened = %v, want %v", e.opened, want)
	}
	data, _ := os.ReadFile(a.Fields["path"].(string))
	if string(data) != "# Plan" {
		t.Fatalf("content = %q", data)
	}
	kids := e.get("task:eng-1").Children
	if len(kids) != 3 || kids[0].Kind != "task" || kids[1].Addr != "artifact:eng-1/01-ticket.md" || kids[2].Addr != "artifact:eng-1/notes/05-plan.md" {
		t.Fatalf("root children = %+v", kids)
	}
	sub := e.get("task:eng-1/pr1")
	if files := sub.Fields["artifactFiles"].([]tasks.Artifact); len(files) != 2 || len(sub.Children) != 0 {
		t.Fatalf("sub-task artifacts = %+v children = %+v", files, sub.Children)
	}

	e.ok("artifact:eng-1/01-ticket.md", "delete", "")
	if len(e.get("task:eng-1").Fields["artifactFiles"].([]tasks.Artifact)) != 1 {
		t.Fatal("delete did not remove the artifact")
	}
	for _, addr := range []tree.Addr{"artifact:eng-1/../x", "artifact:eng-1//etc/passwd", "artifact:eng-1--pr1/x.md", "artifact:nope/x.md"} {
		if r := e.do(addr, "write", `{"content":"x"}`); r.OK {
			t.Fatalf("%s accepted", addr)
		}
	}
}

func TestWatchReportsDiskChanges(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"t","slug":"eng-2"}`)
	changes := make(chan []tree.Addr, 16)
	e.tree.OnChange = func(addrs []tree.Addr) { changes <- addrs }
	go e.svc.Watch(t.Context(), 10*time.Millisecond)
	time.Sleep(30 * time.Millisecond)
	os.WriteFile(filepath.Join(e.home, "tasks", "eng-2", "research.md"), []byte("r"), 0o644)
	timeout := time.After(5 * time.Second)
	for {
		select {
		case addrs := <-changes:
			if slices.Contains(addrs, "artifact:eng-2/research.md") && slices.Contains(addrs, "task:eng-2") {
				return
			}
		case <-timeout:
			t.Fatal("no change reported")
		}
	}
}

func TestSetLink(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Rate-limit uploads","slug":"eng-482"}`)

	e.ok("task:eng-482", "set-link", `{"url":"https://linear.app/acme/issue/ENG-482","label":"ENG-482"}`)
	var link tasks.Link
	json.Unmarshal(e.get("task:eng-482").Fields["link"].(json.RawMessage), &link)
	if link != (tasks.Link{URL: "https://linear.app/acme/issue/ENG-482", Label: "ENG-482"}) {
		t.Fatalf("link = %+v", link)
	}

	e.ok("task:eng-482", "set-link", `{}`)
	if got := e.get("task:eng-482").Fields["link"].(json.RawMessage); got != nil {
		t.Fatalf("cleared link = %s", got)
	}
}

func TestStage(t *testing.T) {
	list := []string{"Spec", "Build"}
	e := newEnvWith(t, tasks.Options{Stages: func() []string { return list }})
	e.ok("project:api-gateway", "create-task", `{"title":"Rate-limit uploads","slug":"eng-482"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"pr1"}`)
	stage := func(addr tree.Addr) any { return e.get(addr).Fields["stage"] }
	if stage("task:eng-482") != "Spec" || stage("task:eng-482/pr1") != "Spec" {
		t.Fatalf("new stages = %v, %v", stage("task:eng-482"), stage("task:eng-482/pr1"))
	}

	if r := e.ok("task:eng-482/pr1", "set-stage", `{"stage":"Build"}`); r.Message != `task:eng-482/pr1 status set to "Build"` {
		t.Fatalf("message = %q", r.Message)
	}
	if sub := e.get("task:eng-482").Children[0]; sub.Stage != "Build" {
		t.Fatalf("summary = %+v", sub)
	}
	r := e.do("task:eng-482/pr1", "set-stage", `{"stage":"Building"}`)
	if r.OK || !strings.Contains(r.Message, `must be one of "Spec", "Build", ""`) {
		t.Fatalf("unknown stage = %+v", r)
	}
	list = []string{"Spec", "Build", "Building"}
	e.ok("task:eng-482/pr1", "set-stage", `{"stage":"Building"}`)

	if r := e.ok("task:eng-482", "set-stage", `{"stage":""}`); r.Message != "task:eng-482 has no status" || stage("task:eng-482") != "" {
		t.Fatalf("clear = %q, stage %v", r.Message, stage("task:eng-482"))
	}

	e.ok("task:eng-482/pr1", "done", "")
	e.ok("task:eng-482/pr1", "set-stage", `{"stage":"Spec"}`)
	e.ok("task:eng-482", "archive", "")
	if n := e.get("task:eng-482/pr1"); strings.Contains(names(n), "set-stage") || n.Fields["stage"] != "Spec" {
		t.Fatalf("archived: actions %q, stage %v", names(n), n.Fields["stage"])
	}
	e.ok("task:eng-482/pr1", "reopen", "")
	if stage("task:eng-482/pr1") != "Spec" {
		t.Fatalf("reopened stage = %v", stage("task:eng-482/pr1"))
	}

	bare := newEnv(t)
	bare.ok("project:api-gateway", "create-task", `{"title":"t","slug":"eng-1"}`)
	if got := bare.get("task:eng-1").Fields["stage"]; got != "" {
		t.Fatalf("stage without a list = %v", got)
	}
}

func TestPinnedShortcuts(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Rate-limit uploads","slug":"eng-482"}`)
	pinned := func() string {
		b, _ := json.Marshal(e.get("task:eng-482").Fields["shortcuts"])
		return string(b)
	}
	if got := pinned(); got != `[]` {
		t.Fatalf("new task shortcuts = %s", got)
	}

	e.ok("task:eng-482", "add-shortcut", `{"label":"Spec","url":"https://notion.so/spec"}`)
	e.ok("task:eng-482", "add-shortcut", `{"label":"Review","panel":"pr"}`)
	e.ok("task:eng-482", "add-shortcut", `{"label":"Spec","url":"https://notion.so/spec-v2"}`)
	if got := pinned(); got != `[{"label":"Review","panel":"pr"},{"label":"Spec","url":"https://notion.so/spec-v2"}]` {
		t.Fatalf("shortcuts = %s", got)
	}

	if r := e.do("task:eng-482", "add-shortcut", `{"label":"Empty"}`); r.OK {
		t.Fatal("added a shortcut with no target")
	}
	if r := e.do("task:eng-482", "remove-shortcut", `{"label":"Nope"}`); r.OK {
		t.Fatal("removed a missing shortcut")
	}

	e.ok("task:eng-482", "remove-shortcut", `{"label":"Review"}`)
	e.ok("task:eng-482", "remove-shortcut", `{"label":"Spec"}`)
	if got := pinned(); got != `[]` {
		t.Fatalf("shortcuts after removal = %s", got)
	}
}

func TestRename(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Rate-limit uploads","slug":"eng-482"}`)
	before := e.get("task:eng-482").Fields

	e.ok("task:eng-482", "rename", `{"title":"  Faster boot "}`)
	after := e.get("task:eng-482")
	if after.Title != "Faster boot" {
		t.Fatalf("title = %q", after.Title)
	}
	for _, k := range []string{"slug", "branch", "worktree"} {
		if after.Fields[k] != before[k] {
			t.Fatalf("%s = %v, was %v", k, after.Fields[k], before[k])
		}
	}

	if r := e.do("task:eng-482", "rename", `{"title":"   "}`); r.OK {
		t.Fatal("empty title renamed")
	}
}

const prompt = "hey, so the upload endpoint crashes on 0-byte files. Can you reproduce it and add a test?\nThe log is attached."

const standIn = "hey, so the upload endpoint crashes on 0-byte files. Can you…"

func named(kind, title string, err error) func(context.Context, string) (string, string, error) {
	return func(context.Context, string) (string, string, error) { return kind, title, err }
}

func TestNamesFromPrompt(t *testing.T) {
	uploads := named("fix", "Handle 0-byte uploads", nil)
	for name, c := range map[string]struct {
		name                func(context.Context, string) (string, string, error)
		args                string
		title, slug, branch string
	}{
		"generated":    {uploads, ``, `Handle 0-byte uploads`, `handle-0-byte-uploads-\w{4}`, `fix/handle-0-byte-uploads-\w{4}`},
		"given title":  {uploads, `,"title":"Upload crash"`, `Upload crash`, `upload-crash-\w{4}`, `fix/upload-crash-\w{4}`},
		"given slug":   {uploads, `,"slug":"eng-9"`, `Handle 0-byte uploads`, `eng-9`, `eng-9`},
		"given branch": {uploads, `,"branch":"mine"`, `Handle 0-byte uploads`, `handle-0-byte-uploads-\w{4}`, `mine`},
		"failed":       {named("", "", errors.New("claude: not found")), ``, regexp.QuoteMeta(standIn), `hey-so-the-upload-endpoint-crashes-on-0-\w{4}`, `hey-so-the-upload-endpoint-crashes-on-0-\w{4}`},
	} {
		t.Run(name, func(t *testing.T) {
			e := newEnvWith(t, tasks.Options{Name: c.name})
			addr := e.ok("project:api-gateway", "create-task", `{"prompt":`+strconv.Quote(prompt)+c.args+`}`).Addr
			tk, err := e.svc.Lookup(t.Context(), addr)
			if err != nil {
				t.Fatal(err)
			}
			for _, f := range [][2]string{{tk.Title, c.title}, {tk.Slug, c.slug}, {tk.Branch, c.branch}, {git(t, tk.Worktree, "branch", "--show-current"), c.branch}} {
				if !regexp.MustCompile("^" + f[1] + "$").MatchString(f[0]) {
					t.Errorf("got %q, want %q", f[0], f[1])
				}
			}
			if _, suffix, ok := strings.Cut(tk.Branch, "/"); ok && suffix != tk.Slug {
				t.Errorf("branch %q does not end in slug %q", tk.Branch, tk.Slug)
			}
		})
	}
}

func TestGivenTitleAndSlugSkipNaming(t *testing.T) {
	e := newEnvWith(t, tasks.Options{Name: func(context.Context, string) (string, string, error) {
		t.Error("named a task that has a title and a slug")
		return "", "", nil
	}})
	e.ok("project:api-gateway", "create-task", `{"title":"Upload crash","slug":"eng-9","prompt":"Fix it"}`)
}

func TestKindTakenByABranch(t *testing.T) {
	e := newEnvWith(t, tasks.Options{Name: named("fix", "Handle 0-byte uploads", nil)})
	git(t, e.repo, "branch", "fix")
	addr := e.ok("project:api-gateway", "create-task", `{"prompt":"Fix it"}`).Addr
	if got := e.get(addr).Fields["branch"]; got != addr.Path() {
		t.Fatalf("branch = %q", got)
	}
}

func TestSubtaskBranchExtendsParentBranch(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Uploads","slug":"uploads","branch":"fix/uploads"}`)
	addr := e.ok("task:uploads", "create-subtask", `{"name":"pr1-store"}`).Addr
	if f := e.get(addr).Fields; f["branch"] != "fix/uploads-pr1-store" || f["base"] != "fix/uploads" {
		t.Fatalf("branch = %q, base = %q", f["branch"], f["base"])
	}
}

func TestSubtaskPRs(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Rate limit","slug":"eng-482"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"pr1"}`)
	e.ok("task:eng-482/pr1", "create-subtask", `{"name":"deep"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"pr2"}`)
	for slug, pr := range map[string]string{"eng-482--pr1": `{"number":41}`, "eng-482--pr1--deep": `{"number":42}`} {
		if _, err := e.db.Exec(`UPDATE tasks SET pr = ? WHERE slug = ?`, pr, slug); err != nil {
			t.Fatal(err)
		}
	}

	for addr, want := range map[tree.Addr]string{
		"task:eng-482":     `[{"addr":"task:eng-482/pr1","title":"pr1","pr":{"number":41}},{"addr":"task:eng-482/pr1/deep","title":"deep","pr":{"number":42}}]`,
		"task:eng-482/pr2": `[]`,
	} {
		if got, _ := json.Marshal(e.get(addr).Fields["prs"]); string(got) != want {
			t.Errorf("%s prs = %s", addr, got)
		}
	}
}

func TestLinkedPRs(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"Rate limit","slug":"eng-482"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"pr1"}`)
	e.ok("task:eng-482", "create-subtask", `{"name":"pr2"}`)
	if _, err := e.db.Exec(`UPDATE tasks SET pr = '{"number":40,"url":"u/40"}' WHERE slug = 'eng-482';
		UPDATE tasks SET pr = '{"number":41,"url":"u/41"}' WHERE slug = 'eng-482--pr1';
		INSERT INTO task_prs (task_id, url, pr) SELECT id, 'u/40', '{"number":40,"url":"u/40"}' FROM tasks WHERE slug = 'eng-482';
		INSERT INTO task_prs (task_id, url, pr) SELECT id, 'u/41', '{"number":41,"url":"u/41"}' FROM tasks WHERE slug = 'eng-482';
		INSERT INTO task_prs (task_id, url, pr) SELECT id, 'u/44', '{"number":44,"title":"Fix flaky","url":"u/44"}' FROM tasks WHERE slug IN ('eng-482', 'eng-482--pr1');
		INSERT INTO task_prs (task_id, url, pr) SELECT id, 'u/45', '{"number":45,"url":"u/45"}' FROM tasks WHERE slug = 'eng-482--pr1';
		INSERT INTO task_prs (task_id, url) SELECT id, 'u/46' FROM tasks WHERE slug = 'eng-482'`); err != nil {
		t.Fatal(err)
	}

	type refs = []struct {
		Addr, Title string
		PR          struct{ Number int }
	}
	read := func(addr tree.Addr, field string) (refs, string) {
		data, _ := json.Marshal(e.get(addr).Fields[field])
		var out refs
		json.Unmarshal(data, &out)
		return out, string(data)
	}
	linked, raw := read("task:eng-482", "linkedPrs")
	if len(linked) != 2 || linked[0].PR.Number+linked[1].PR.Number != 44+45 {
		t.Errorf("linkedPrs = %s", raw)
	}
	for _, l := range linked {
		if want := map[int]string{44: "Fix flaky", 45: "pr1"}[l.PR.Number]; l.Title != want {
			t.Errorf("title of #%d = %q, want %q", l.PR.Number, l.Title, want)
		}
	}
	if prs, raw := read("task:eng-482", "prs"); len(prs) != 1 || prs[0].PR.Number != 41 {
		t.Errorf("prs = %s", raw)
	}
	if _, raw := read("task:eng-482/pr2", "linkedPrs"); raw != "[]" {
		t.Errorf("linkedPrs without any = %s", raw)
	}
}

func childAddrs(n tree.Node) string {
	var out []string
	for _, c := range n.Children {
		if c.Kind == "task" {
			out = append(out, string(c.Addr))
		}
	}
	return strings.Join(out, " ")
}

func TestMove(t *testing.T) {
	e := newEnv(t)
	for _, slug := range []string{"a", "b", "c"} {
		e.ok("project:api-gateway", "create-task", `{"title":"`+slug+`","slug":"`+slug+`"}`)
	}
	e.ok("task:a", "create-subtask", `{"name":"x"}`)
	e.ok("task:a", "create-subtask", `{"name":"y"}`)
	roots := func() string { return childAddrs(e.get("project:api-gateway")) }

	e.ok("task:c", "move", `{"before":"task:a"}`)
	if got := roots(); got != "task:c task:a task:b" {
		t.Fatalf("after moving c first: %s", got)
	}
	e.ok("task:c", "move", `{}`)
	if got := roots(); got != "task:a task:b task:c" {
		t.Fatalf("after moving c last: %s", got)
	}
	e.ok("task:a/y", "move", `{"before":"task:a/x"}`)
	if got := childAddrs(e.get("task:a")); got != "task:a/y task:a/x" {
		t.Fatalf("sub-tasks: %s", got)
	}
	if r := e.do("task:b", "move", `{"before":"task:a/x"}`); r.OK || !strings.Contains(r.Message, "sibling") {
		t.Fatalf("move before a non-sibling: %+v", r)
	}
	e.ok("project:api-gateway", "create-task", `{"title":"d","slug":"d"}`)
	if got := roots(); got != "task:a task:b task:c task:d" {
		t.Fatalf("new task must come last: %s", got)
	}
}

func TestArtifactSessions(t *testing.T) {
	e := newEnv(t)
	e.ok("project:api-gateway", "create-task", `{"title":"t","slug":"eng-1"}`)
	e.ok("task:eng-1", "create-subtask", `{"name":"pr1"}`)
	e.ok("task:eng-1", "create-subtask", `{"name":"pr2"}`)
	e.ok("project:api-gateway", "create-task", `{"title":"t","slug":"eng-2"}`)
	for id8, slug := range map[string]string{"root": "eng-1", "one": "eng-1--pr1", "two": "eng-1--pr2", "far": "eng-2"} {
		if _, err := e.db.Exec(`INSERT INTO sessions (id, id8, task_id, harness, title, created_by)
			VALUES (?, ?, (SELECT id FROM tasks WHERE slug = ?), 'claude', 'S', 'user')`, "id-"+id8, id8, slug); err != nil {
			t.Fatal(err)
		}
	}
	write := func(by tree.Actor, file string) {
		t.Helper()
		op := tree.Op{Target: tree.Addr("artifact:eng-1/" + file), Action: "write", Args: json.RawMessage(`{"content":"x"}`)}
		if r := e.tree.Do(t.Context(), by, []tree.Op{op})[0]; !r.OK {
			t.Fatal(r.Message)
		}
	}
	session := func(id8 string) tree.Actor { return tree.Actor{Kind: "session", ID: id8} }
	write(session("root"), "plan.md")
	write(session("one"), "review1.md")
	write(session("two"), "review2.md")
	write(session("one"), "shared.md")
	write(session("two"), "shared.md")
	write(session("two"), "shared.md")
	write(session("far"), "brief.md")
	write(session("ghost"), "ghost.md")
	write(tree.Actor{Kind: "user"}, "notes.md")

	for task, want := range map[tree.Addr]string{
		"task:eng-1":     "brief.md[session:far] ghost.md[] notes.md[] plan.md[session:root] -review1.md[session:one] -review2.md[session:two] -shared.md[session:one session:two]",
		"task:eng-1/pr1": "brief.md[session:far] ghost.md[] notes.md[] plan.md[session:root] review1.md[session:one] -review2.md[session:two] shared.md[session:one session:two]",
	} {
		var got []string
		for _, f := range e.get(task).Fields["artifactFiles"].([]tasks.Artifact) {
			mark := ""
			if f.Elsewhere {
				mark = "-"
			}
			got = append(got, fmt.Sprint(mark, f.Title, f.Sessions))
		}
		if s := strings.Join(got, " "); s != want {
			t.Errorf("%s sees\n%s, want\n%s", task, s, want)
		}
	}
}
