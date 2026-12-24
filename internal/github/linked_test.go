package github_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"testing"

	"github.com/crashPopeye/layer8/internal/github"
	"github.com/crashPopeye/layer8/internal/tree"
)

const create = "gh pr create --head fix-flaky --fill"

func prURL(n int) string { return fmt.Sprintf("https://github.com/o/api/pull/%d", n) }

// ran stores a Bash call and its result in the session of the task at slug.
func (e *env) ran(slug, command string, content any) {
	e.T.Helper()
	if _, err := e.DB.Exec(`INSERT OR IGNORE INTO sessions (id, id8, task_id, harness, title, created_by)
		SELECT slug, slug, id, 'claude', 'S', 'user' FROM tasks WHERE slug = ?`, slug); err != nil {
		e.T.Fatal(err)
	}
	var calls int
	e.DB.QueryRow(`SELECT count(*) FROM session_events`).Scan(&calls)
	id := fmt.Sprintf("tu_%d", calls)
	for _, ev := range []struct {
		kind string
		data map[string]any
	}{
		{"tool_use", map[string]any{"id": id, "name": "Bash", "input": map[string]any{"command": command}}},
		{"tool_result", map[string]any{"toolUseId": id, "content": content}},
	} {
		data, _ := json.Marshal(ev.data)
		if _, err := e.DB.Exec(`INSERT INTO session_events (session_id, type, data) VALUES (?, ?, ?)`, slug, ev.kind, string(data)); err != nil {
			e.T.Fatal(err)
		}
	}
}

func (e *env) linked(task tree.Addr) map[int]github.PR {
	e.T.Helper()
	data, _ := json.Marshal(e.Get(task).Fields["linkedPrs"])
	var refs []struct{ PR github.PR }
	if err := json.Unmarshal(data, &refs); err != nil {
		e.T.Fatal(err)
	}
	out := map[int]github.PR{}
	for _, r := range refs {
		out[r.PR.Number] = r.PR
	}
	return out
}

func (e *env) wantLinked(task tree.Addr, want ...int) {
	e.T.Helper()
	got := []int{}
	for n := range e.linked(task) {
		got = append(got, n)
	}
	slices.Sort(got)
	if !slices.Equal(got, want) {
		e.T.Fatalf("%s linked %v, want %v", task, got, want)
	}
}

func setupTask(t *testing.T) *env {
	t.Helper()
	t.Parallel()
	e := setup(t)
	e.OK("project:api", "create-task", map[string]any{"title": "Rate limit", "slug": "rate-limit"})
	return e
}

func TestScanLinksCreatedPRs(t *testing.T) {
	e := setupTask(t)
	e.OK("project:api", "create-task", map[string]any{"title": "Old", "slug": "old"})
	e.ran("rate-limit", create, prURL(11))
	e.ran("rate-limit", create, "ok created #12 "+prURL(12)+"\n")
	e.ran("rate-limit", create, []map[string]any{{"type": "text", "text": "Creating pull request\n" + prURL(13)}})
	e.ran("rate-limit", create, prURL(14)+"\n"+prURL(15))
	e.ran("rate-limit", create, "a pull request for branch \"x\" already exists:\n"+prURL(16))
	e.ran("rate-limit", "gh pr list", prURL(21))
	e.ran("rate-limit", create, "see "+prURL(22)+" for the first one")
	e.ran("old", create, prURL(23))
	e.OK("task:old", "archive", nil)

	e.svc.RefreshAll(t.Context())
	e.wantLinked("task:rate-limit", 11, 12, 13, 14, 15, 16)
	e.wantLinked("task:old")
	if pr := e.linked("task:rate-limit")[11]; pr.Title != "Title 11" || pr.Head != "head-11" || pr.ChecksState != "failure" || pr.UnresolvedThreads != 1 {
		t.Errorf("pr = %+v", pr)
	}
}

func TestScanAgain(t *testing.T) {
	e := setupTask(t)
	e.ran("rate-limit", create, prURL(11))
	e.svc.RefreshAll(t.Context())
	e.ran("rate-limit", create, prURL(12))
	e.svc.RefreshAll(t.Context())
	e.wantLinked("task:rate-limit", 11, 12)

	restarted := github.Register(e.Tree, e.DB, e.client)
	restarted.RefreshAll(t.Context())
	var rows int
	e.DB.QueryRow(`SELECT count(*) FROM task_prs`).Scan(&rows)
	if rows != 2 {
		t.Errorf("%d links, want 2", rows)
	}
	e.wantLinked("task:rate-limit", 11, 12)
}

func TestRefreshAllReadsOpenLinkedPRs(t *testing.T) {
	e := setupTask(t)
	e.OK("task:rate-limit", "create-subtask", map[string]any{"name": "pr2"})
	e.ran("rate-limit--pr2", create, prURL(11)+"\n"+prURL(12))
	e.gh.states[12] = "MERGED"
	e.svc.RefreshAll(t.Context())

	e.gh.reads, e.changes = nil, nil
	e.svc.RefreshAll(t.Context())
	if !slices.Equal(e.gh.reads, []int{11}) || len(e.changes) != 0 {
		t.Fatalf("read %v, changes %v", e.gh.reads, e.changes)
	}
	e.gh.states[11] = "CLOSED"
	e.svc.RefreshAll(t.Context())
	if len(e.changes) != 1 || !slices.Equal(slices.Sorted(slices.Values(e.changes[0])), []tree.Addr{"task:rate-limit", "task:rate-limit/pr2"}) {
		t.Errorf("changes = %v", e.changes)
	}
	if state := e.linked("task:rate-limit")[11].State; state != "closed" {
		t.Errorf("state = %s", state)
	}
}

func TestBranchPRIsReadOnce(t *testing.T) {
	e := setupTask(t)
	e.gh.pulls["rate-limit"] = []pull{{9, "open"}}
	e.ran("rate-limit", create, prURL(9))
	e.svc.RefreshAll(t.Context())
	if !slices.Equal(e.gh.reads, []int{9}) {
		t.Errorf("read %v", e.gh.reads)
	}
	e.wantLinked("task:rate-limit")
}

func TestReplacedPRStaysLinked(t *testing.T) {
	e := setupTask(t)
	e.gh.pulls["rate-limit"] = []pull{{5, "open"}}
	e.svc.RefreshAll(t.Context())
	e.gh.pulls["rate-limit"] = []pull{{6, "open"}, {5, "closed"}}
	e.gh.states[5] = "CLOSED"
	e.svc.RefreshAll(t.Context())
	if pr := e.pr("task:rate-limit"); pr.Number != 6 {
		t.Fatalf("pr = %+v", pr)
	}
	e.wantLinked("task:rate-limit", 5)
	if state := e.linked("task:rate-limit")[5].State; state != "closed" {
		t.Errorf("state = %s", state)
	}
}

func TestRefreshPRLinksSessionPRs(t *testing.T) {
	e := setupTask(t)
	e.ran("rate-limit", create, prURL(11))
	if res := e.OK("task:rate-limit", "refresh-pr", nil); res.Message != "no pull request from rate-limit" {
		t.Errorf("message = %s", res.Message)
	}
	e.wantLinked("task:rate-limit", 11)
}
