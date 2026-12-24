package github

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/crashPopeye/layer8/internal/diff"
	"github.com/crashPopeye/layer8/internal/projects"
	"github.com/crashPopeye/layer8/internal/tree"
)

// Service owns the pull request actions of tasks and refreshes open pull requests.
type Service struct {
	db   *sql.DB
	tree *tree.Tree
	gh   *Client

	scanning sync.Mutex
	scanned  int64
}

// Register adds the open-pr and refresh-pr actions to tasks; it needs diff.Register for the ahead field.
func Register(t *tree.Tree, db *sql.DB, gh *Client) *Service {
	s := &Service{db: db, tree: t, gh: gh}
	t.Extend("task",
		tree.Action{Name: "open-pr", Help: "Push the branch and open its pull request against the task's base, or link the one already open",
			Live: true, When: canOpen, Run: s.openPR,
			Args: json.RawMessage(`{"type":"object","properties":{
				"title":{"type":"string","description":"Defaults to the task title"},
				"body":{"type":"string","description":"Defaults to the pr-description.md artifact, or pr-description-<sub-task name>.md on a sub-task; empty when that file is missing"},
				"draft":{"type":"boolean"}}}`)},
		tree.Action{Name: "refresh-pr", Help: "Find the branch's pull request and those opened by the task's sessions, and read their state, checks and review threads now", When: canRefresh, Run: s.refreshPR},
	)
	return s
}

func str(n tree.Node, field string) string {
	s, _ := n.Fields[field].(string)
	return s
}

func prOf(n tree.Node) *PR {
	raw, _ := n.Fields["pr"].(json.RawMessage)
	var pr *PR
	json.Unmarshal(raw, &pr)
	return pr
}

func canOpen(n tree.Node) bool {
	ahead, _ := n.Fields["ahead"].(int)
	pr := prOf(n)
	return str(n, "status") == "active" && ahead > 0 && str(n, "project") != "project:"+projects.Quick && (pr == nil || pr.State != "open")
}

func canRefresh(n tree.Node) bool {
	return str(n, "status") != "archived" && str(n, "project") != "project:"+projects.Quick
}

func descriptionFile(task tree.Addr) string {
	if i := strings.LastIndex(string(task), "/"); i >= 0 {
		return "pr-description-" + string(task[i+1:]) + ".md"
	}
	return "pr-description.md"
}

func (s *Service) openPR(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var a struct {
		Title, Body string
		Draft       bool
	}
	json.Unmarshal(args, &a)
	dir, branch := str(n, "worktree"), str(n, "branch")
	if err := diff.Push(ctx, dir, branch); err != nil {
		return tree.Result{}, err
	}
	repo, err := Repo(ctx, dir)
	if err != nil {
		return tree.Result{}, err
	}
	number, open, err := s.gh.FindPR(ctx, repo, branch)
	if err != nil {
		return tree.Result{}, err
	}
	verb, note := "linked", ""
	if !open {
		if a.Body == "" {
			file := descriptionFile(n.Addr)
			body, err := os.ReadFile(filepath.Join(str(n, "artifacts"), file))
			if err != nil {
				note = fmt.Sprintf(" without a description: could not read %s", file)
			}
			a.Body = string(body)
		}
		pr := NewPR{Title: cmp.Or(a.Title, n.Title), Body: a.Body, Head: branch, Base: str(n, "base"), Draft: a.Draft}
		if number, err = s.gh.CreatePR(ctx, repo, pr); err != nil {
			return tree.Result{}, err
		}
		verb = "opened"
	}
	pr, err := s.refresh(ctx, n, number)
	if err != nil {
		return tree.Result{}, err
	}
	return tree.Result{Message: fmt.Sprintf("%s PR #%d %s%s", verb, pr.Number, pr.URL, note), Data: pr}, nil
}

func (s *Service) refreshPR(ctx context.Context, n tree.Node, _ json.RawMessage, _ tree.Actor) (tree.Result, error) {
	pr, found, err := s.sync(ctx, n)
	if err := errors.Join(err, s.scan(ctx), s.refreshLinked(ctx, str(n, "slug"))); err != nil {
		return tree.Result{}, err
	}
	if !found {
		return tree.Result{Message: "no pull request from " + str(n, "branch")}, nil
	}
	return tree.Result{Message: fmt.Sprintf("PR #%d is %s, checks %s", pr.Number, pr.State, cmp.Or(pr.ChecksState, "none")), Data: pr}, nil
}

// sync looks an active task's branch up on GitHub, falling back to the stored PR, and refreshes what it finds.
func (s *Service) sync(ctx context.Context, n tree.Node) (PR, bool, error) {
	prev := prOf(n)
	number := 0
	if str(n, "status") == "active" {
		repo, err := Repo(ctx, str(n, "worktree"))
		if err != nil {
			return PR{}, false, err
		}
		if number, _, err = s.gh.FindPR(ctx, repo, str(n, "branch")); err != nil {
			return PR{}, false, err
		}
	}
	switch {
	case number == 0 && prev == nil:
		return PR{}, false, nil
	case number == 0:
		number = prev.Number
	}
	if prev != nil && prev.Number == number && prev.State != "open" {
		return *prev, true, nil
	}
	pr, err := s.refresh(ctx, n, number)
	return pr, true, err
}

// repoOf returns the repository of the task's stored pull request, else of its worktree's origin.
func (s *Service) repoOf(ctx context.Context, n tree.Node) (string, error) {
	if pr := prOf(n); pr != nil {
		if repo := RepoOfURL(pr.URL); repo != "" {
			return repo, nil
		}
	}
	return Repo(ctx, str(n, "worktree"))
}

// read returns the pull request's state, with log tails of failed jobs, reusing those in seen.
func (s *Service) read(ctx context.Context, repo string, number int, seen []Check) (PR, error) {
	pr, err := s.gh.Status(ctx, repo, number)
	if err != nil {
		return PR{}, err
	}
	for i, c := range pr.Checks {
		if c.State != "failure" || c.Job == 0 {
			continue
		}
		if j := slices.IndexFunc(seen, func(o Check) bool { return o.Job == c.Job && o.LogTail != "" }); j >= 0 {
			pr.Checks[i].LogTail = seen[j].LogTail
		} else if tail, err := s.gh.LogTail(ctx, repo, c.Job, 40); err == nil {
			pr.Checks[i].LogTail = tail
		}
	}
	return pr, nil
}

// refresh reads the pull request and stores it on the task when it changed; one it replaces stays linked.
func (s *Service) refresh(ctx context.Context, n tree.Node, number int) (PR, error) {
	repo, err := s.repoOf(ctx, n)
	if err != nil {
		return PR{}, err
	}
	prev := prOf(n)
	var seen []Check
	if prev != nil {
		seen = prev.Checks
	}
	pr, err := s.read(ctx, repo, number, seen)
	if err != nil {
		return PR{}, err
	}
	data, _ := json.Marshal(pr)
	raw, _ := n.Fields["pr"].(json.RawMessage)
	if string(raw) == string(data) {
		return pr, nil
	}
	if prev != nil && prev.Number != pr.Number {
		if _, err := s.db.ExecContext(ctx, `INSERT OR REPLACE INTO task_prs (task_id, url, pr) SELECT id, ?, ? FROM tasks WHERE slug = ?`,
			prev.URL, string(raw), str(n, "slug")); err != nil {
			return PR{}, err
		}
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET pr = ? WHERE slug = ?`, string(data), str(n, "slug")); err != nil {
		return PR{}, err
	}
	s.tree.Changed(lineage(n.Addr)...)
	return pr, nil
}

func addrOf(slug string) tree.Addr {
	return tree.Addr("task:" + strings.ReplaceAll(slug, "--", "/"))
}

// lineage returns addr and the address of every task above it.
func lineage(addr tree.Addr) []tree.Addr {
	out := []tree.Addr{addr}
	for a := string(addr); strings.Contains(a, "/"); {
		a = a[:strings.LastIndex(a, "/")]
		out = append(out, tree.Addr(a))
	}
	return out
}

// Poll runs RefreshAll now and then every interval until ctx ends.
func (s *Service) Poll(ctx context.Context, every time.Duration) {
	for {
		s.RefreshAll(ctx)
		select {
		case <-ctx.Done():
			return
		case <-time.After(every):
		}
	}
}

// RefreshAll links and refreshes the pull requests of every active task, and every other pull request still open.
func (s *Service) RefreshAll(ctx context.Context) {
	rows, err := s.db.QueryContext(ctx, `SELECT t.slug FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
		WHERE (t.status = 'active' AND coalesce(p.name, '') != ?) OR json_extract(t.pr, '$.state') = 'open'`, projects.Quick)
	if err != nil {
		slog.Warn("listing tasks for pull requests failed", "err", err)
		return
	}
	var slugs []string
	for rows.Next() {
		var slug string
		if rows.Scan(&slug) == nil {
			slugs = append(slugs, slug)
		}
	}
	rows.Close()
	for _, slug := range slugs {
		addr := addrOf(slug)
		n, err := s.tree.Get(tree.WithRead(ctx, tree.Stored), tree.Actor{Kind: "user"}, addr, 0)
		if err == nil {
			_, _, err = s.sync(ctx, n)
		}
		if err != nil && prOf(n) != nil {
			slog.Warn("pull request refresh failed", "task", addr, "err", err)
		}
	}
	if err := errors.Join(s.scan(ctx), s.refreshLinked(ctx, "")); err != nil {
		slog.Warn("refreshing linked pull requests failed", "err", err)
	}
}
