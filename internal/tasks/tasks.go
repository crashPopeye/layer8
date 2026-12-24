// Package tasks provides tasks and sub-tasks with their branches and worktrees, and the artifacts shared by a task tree.
package tasks

import (
	"cmp"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/crashPopeye/layer8/internal/config"
	"github.com/crashPopeye/layer8/internal/gitx"
	"github.com/crashPopeye/layer8/internal/projects"
	"github.com/crashPopeye/layer8/internal/shortcuts"
	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/tree"
)

// Options configures Register.
type Options struct {
	Home string
	Apps config.Apps
	// Open runs macOS open with args; nil runs /usr/bin/open.
	Open func(ctx context.Context, args ...string) error
	// Name returns the kind of work a task's first prompt describes, such as fix, and a short title for it; nil names tasks by the prompt's first line.
	Name func(ctx context.Context, prompt string) (kind, title string, err error)
	// Stages returns the user's ordered task statuses; nil means new tasks start without one.
	Stages func() []string
}

// Service owns the task and artifact kinds.
type Service struct {
	db   *sql.DB
	tree *tree.Tree
	o    Options
}

// Task is a task or sub-task with the paths it works in.
type Task struct {
	ID          int64
	Slug        string
	Title       string
	Branch      string
	Base        string
	Worktree    string
	Status      string
	Stage       string
	Project     string
	ProjectPath string
	CreatedBy   string
	Link, PR    json.RawMessage
	Shortcuts   []shortcuts.Shortcut
	// Artifacts is the folder shared by every task in the tree.
	Artifacts string
}

// Addr returns the task's address, task:<root>/<child>….
func (t Task) Addr() tree.Addr { return AddrOf(t.Slug) }

// Root returns the slug of the task at the top of the tree.
func (t Task) Root() string { return rootOf(t.Slug) }

// AddrOf returns the address of the task with slug.
func AddrOf(slug string) tree.Addr { return tree.Addr("task:" + strings.ReplaceAll(slug, "--", "/")) }

func rootOf(slug string) string {
	root, _, _ := strings.Cut(slug, "--")
	return root
}

// parent returns the address of the task's parent task, or of its project for a root task, or the app for a root task without one.
func (t Task) parent() tree.Addr {
	if i := strings.LastIndex(t.Slug, "--"); i >= 0 {
		return AddrOf(t.Slug[:i])
	}
	return t.project()
}

// project returns the address of the task's project, or the app when its project was removed.
func (t Task) project() tree.Addr {
	if t.Project == "" {
		return "app"
	}
	return tree.Addr("project:" + t.Project)
}

// Register adds the task and artifact kinds to t, and tasks under projects.
func Register(t *tree.Tree, db *sql.DB, o Options) *Service {
	s := &Service{db: db, tree: t, o: o}
	if s.o.Open == nil {
		s.o.Open = func(ctx context.Context, args ...string) error {
			if out, err := exec.CommandContext(ctx, "open", args...).CombinedOutput(); err != nil {
				return fmt.Errorf("open: %v %s", err, out)
			}
			return nil
		}
	}
	t.Register(tree.Kind{
		Name:     "task",
		Get:      s.get,
		Children: s.children,
		Actions: slices.Concat([]tree.Action{
			{Name: "create-subtask", Help: "Create a child task stacked on this one", When: statusIn("active"), Run: s.createSubtask,
				Args: json.RawMessage(`{"type":"object","required":["name"],"properties":{
					"name":{"type":"string","description":"Short name, becomes the last part of the address"},
					"base":{"type":"string","description":"Sibling sub-task name or branch to stack on, defaults to this task's branch"}}}`)},
			{Name: "done", Help: "Mark the task done; its worktree stays", When: statusIn("active"), Run: s.setStatus("done")},
			{Name: "reopen", Help: "Make the task active again, restoring its worktree", When: reopenable, Run: s.reopen},
			{Name: "archive", Help: "Archive the task and its sub-tasks, removing their worktrees and keeping branches and artifacts", When: statusIn("active", "done"), Run: s.archive},
			{Name: "remove", Help: "Delete the task and its sub-tasks from layer8 for good, stopping their sessions and removing their worktrees; branches and artifacts stay", Run: s.remove},
			{Name: "open", Help: "Open the worktree in the terminal, the editor or Finder", When: statusIn("active", "done"), Run: s.open("worktree"),
				Args: json.RawMessage(`{"type":"object","required":["target"],"properties":{"target":{"enum":["terminal","editor","finder"]}}}`)},
			{Name: "open-folder", Help: "Open the task folder, where artifacts are stored, in the terminal, the editor or Finder", When: statusIn("active", "done"), Run: s.open("artifacts"),
				Args: json.RawMessage(`{"type":"object","required":["target"],"properties":{"target":{"enum":["terminal","editor","finder"]}}}`)},
			{Name: "rename", Help: "Change the task's title; its slug, branch and worktree stay", When: statusIn("active", "done"), Run: s.rename,
				Args: json.RawMessage(`{"type":"object","required":["title"],"properties":{"title":{"type":"string","minLength":1}}}`)},
			{Name: "set-link", Help: "Link the task to a URL outside layer8, such as an issue; an empty url clears it", When: statusIn("active", "done"), Run: s.setLink,
				Args: json.RawMessage(`{"type":"object","properties":{
					"url":{"type":"string"},
					"label":{"type":"string","description":"Short text shown for the link, such as an issue id; defaults to the url"}}}`)},
			{Name: "move", Help: "Move the task in front of a sibling task, or to the end of its siblings", When: statusIn("active", "done"), Run: s.move,
				Args: json.RawMessage(`{"type":"object","properties":{"before":{"type":"string","description":"Address of the sibling task to move in front of; empty moves it to the end"}}}`)},
			{Name: "set-stage", Help: "Set the task's status from the user's list; an empty stage clears it", When: statusIn("active", "done"),
				ArgsFor: s.stageArgs, Run: s.setStage},
		}, shortcuts.Actions(db, "tasks", "slug", "slug", statusIn("active", "done"))),
	})
	t.Register(tree.Kind{
		Name: "artifact",
		Get:  s.getArtifact,
		Actions: []tree.Action{
			{Name: "write", Help: "Replace the artifact's content, creating it if needed", Run: s.writeArtifact,
				Args: json.RawMessage(`{"type":"object","required":["content"],"properties":{"content":{"type":"string"}}}`)},
			{Name: "delete", Help: "Delete the artifact", When: artifactExists, Run: s.deleteArtifact},
			{Name: "reveal", Help: "Show the artifact in Finder", When: artifactExists, Run: s.revealArtifact},
		},
	})
	t.Extend("project", tree.Action{
		Name: "create-task", Help: "Create a task with its own branch, worktree and artifacts folder", Run: s.createTask,
		Args: json.RawMessage(`{"type":"object","properties":{
			"title":{"type":"string"},
			"prompt":{"type":"string","description":"First message of the task; a short title and the branch name are generated from it unless given"},
			"slug":{"type":"string","description":"Short id for the address, branch and folders; by default the title's words and four random characters"},
			"base":{"type":"string","description":"Branch to start from, defaults to the project's default branch"},
			"branch":{"type":"string","description":"Branch name, such as fix/invoice-rounding; defaults to the slug, behind the kind of work (feature/, fix/, refactor/, doc/, test/ or chore/) when both are generated from prompt"}}}`),
	})
	t.Extend("app", tree.Action{
		Name: "quick-task", Help: "Create a task outside any project, in a scratch repository", Run: s.quickTask,
		Args: json.RawMessage(`{"type":"object","properties":{
			"title":{"type":"string","description":"Defaults to Quick session"},
			"prompt":{"type":"string","description":"First message of the task; a short title and the branch name are generated from it unless given"},
			"slug":{"type":"string"}}}`),
	})
	t.AddChildren("project", s.projectTasks)
	t.AddChildren("app", s.looseTasks)
	t.Wrap("project", "remove", func(remove tree.Action) tree.Action {
		run := remove.Run
		remove.Run = func(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
			if err := s.detach(ctx, n.Title); err != nil {
				return tree.Result{}, err
			}
			return run(ctx, n, args, by)
		}
		return remove
	})
	return s
}

// reopenable reports whether a task is done or archived and still belongs to a project to restore its worktree from.
func reopenable(n tree.Node) bool {
	return statusIn("done", "archived")(n) && n.Fields["project"] != "app"
}

func statusIn(statuses ...string) func(tree.Node) bool {
	return func(n tree.Node) bool { return slices.Contains(statuses, n.Fields["status"].(string)) }
}

const taskQuery = `SELECT t.id, t.slug, t.title, t.branch, t.base_ref, t.worktree, t.status, t.stage, t.created_by, t.link, t.pr, t.shortcuts, coalesce(p.name, ''), coalesce(p.path, '')
	FROM tasks t LEFT JOIN projects p ON p.id = t.project_id `

func (s *Service) query(ctx context.Context, where string, args ...any) ([]Task, error) {
	rows, err := s.db.QueryContext(ctx, taskQuery+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Task
	for rows.Next() {
		var t Task
		var link, pr sql.NullString
		var pinned string
		if err := rows.Scan(&t.ID, &t.Slug, &t.Title, &t.Branch, &t.Base, &t.Worktree, &t.Status, &t.Stage, &t.CreatedBy, &link, &pr, &pinned, &t.Project, &t.ProjectPath); err != nil {
			return nil, err
		}
		if link.Valid {
			t.Link = json.RawMessage(link.String)
		}
		if pr.Valid {
			t.PR = json.RawMessage(pr.String)
		}
		t.Shortcuts = shortcuts.Parse(pinned)
		t.Artifacts = s.artifactsDir(t.Root())
		list = append(list, t)
	}
	return list, rows.Err()
}

// Lookup returns the task at addr.
func (s *Service) Lookup(ctx context.Context, addr tree.Addr) (Task, error) {
	if addr.Kind() != "task" {
		return Task{}, fmt.Errorf("%w: %s is not a task", tree.ErrNotFound, addr)
	}
	list, err := s.query(ctx, `WHERE t.slug = ?`, strings.ReplaceAll(addr.Path(), "/", "--"))
	if err != nil {
		return Task{}, err
	}
	if len(list) == 0 {
		return Task{}, fmt.Errorf("%w: %s", tree.ErrNotFound, addr)
	}
	return list[0], nil
}

// Link is a task's reference to something outside layer8, such as an issue in a tracker.
type Link struct {
	URL   string `json:"url"`
	Label string `json:"label"`
}

func (s *Service) setLink(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var l Link
	json.Unmarshal(args, &l)
	var value any
	msg := fmt.Sprintf("%s has no link", n.Addr)
	if l.URL != "" {
		if l.Label == "" {
			l.Label = l.URL
		}
		raw, _ := json.Marshal(l)
		value, msg = string(raw), fmt.Sprintf("%s links to %s", n.Addr, l.URL)
	}
	_, err := s.db.ExecContext(ctx, `UPDATE tasks SET link = ? WHERE slug = ?`, value, n.Fields["slug"])
	return tree.Result{Message: msg}, err
}

func (s *Service) stages() []string {
	if s.o.Stages == nil {
		return nil
	}
	return s.o.Stages()
}

func (s *Service) stageArgs(tree.Node) json.RawMessage {
	enum, _ := json.Marshal(append(s.stages(), ""))
	return json.RawMessage(`{"type":"object","required":["stage"],"properties":{"stage":{"enum":` + string(enum) + `,"description":"Status name; empty clears it"}}}`)
}

func (s *Service) setStage(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var a struct{ Stage string }
	json.Unmarshal(args, &a)
	if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET stage = ? WHERE slug = ?`, a.Stage, n.Fields["slug"]); err != nil {
		return tree.Result{}, err
	}
	s.tree.Changed(n.Fields["parent"].(tree.Addr))
	if a.Stage == "" {
		return tree.Result{Message: fmt.Sprintf("%s has no status", n.Addr)}, nil
	}
	return tree.Result{Message: fmt.Sprintf("%s status set to %q", n.Addr, a.Stage)}, nil
}

func (s *Service) rename(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var a struct{ Title string }
	json.Unmarshal(args, &a)
	title := strings.TrimSpace(a.Title)
	if title == "" {
		return tree.Result{}, errors.New("title is empty")
	}
	t, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET title = ? WHERE id = ?`, title, t.ID); err != nil {
		return tree.Result{}, err
	}
	s.tree.Changed(t.parent())
	return tree.Result{Message: fmt.Sprintf("%s renamed to %q", t.Addr(), title), Addr: t.Addr()}, nil
}

func (s *Service) move(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var a struct{ Before tree.Addr }
	json.Unmarshal(args, &a)
	t, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	ids, err := store.IDs(ctx, s.db, `SELECT id FROM tasks WHERE parent_id IS (SELECT parent_id FROM tasks WHERE id = ?)
		AND project_id IS (SELECT project_id FROM tasks WHERE id = ?) ORDER BY position, id`, t.ID, t.ID)
	if err != nil {
		return tree.Result{}, err
	}
	var before int64
	msg := fmt.Sprintf("moved %s to the end", t.Addr())
	if a.Before != "" {
		b, err := s.Lookup(ctx, a.Before)
		if err != nil {
			return tree.Result{}, err
		}
		before, msg = b.ID, fmt.Sprintf("moved %s in front of %s", t.Addr(), b.Addr())
	}
	if err := store.Move(ctx, s.db, "tasks", ids, t.ID, before); err != nil {
		return tree.Result{}, err
	}
	s.tree.Changed(t.parent())
	return tree.Result{Message: msg}, nil
}

// PRRef is a pull request in a task's lists, with the task it belongs to.
type PRRef struct {
	Addr  tree.Addr       `json:"addr"`
	Title string          `json:"title"`
	PR    json.RawMessage `json:"pr"`
}

// subPRs returns the pull request of every task below slug, in slug order.
func (s *Service) subPRs(ctx context.Context, slug string) ([]PRRef, error) {
	list, err := s.query(ctx, `WHERE t.slug LIKE ? || '--%' AND t.pr IS NOT NULL ORDER BY t.slug`, slug)
	refs := make([]PRRef, len(list))
	for i, t := range list {
		refs[i] = PRRef{Addr: t.Addr(), Title: t.Title, PR: t.PR}
	}
	return refs, err
}

// linkedPRs returns the other pull requests linked to the task at slug and those below it, each once, without those in pr or prs.
func (s *Service) linkedPRs(ctx context.Context, slug string) ([]PRRef, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT slug, title, pr FROM (
			SELECT slug, title, pr, 1 AS rank FROM tasks WHERE pr IS NOT NULL AND (slug = ?1 OR slug LIKE ?1 || '--%')
			UNION ALL
			SELECT t.slug, coalesce(nullif(l.pr ->> '$.title', ''), t.title), l.pr, 2 FROM task_prs l JOIN tasks t ON t.id = l.task_id
			WHERE l.pr IS NOT NULL AND (t.slug = ?1 OR t.slug LIKE ?1 || '--%')
		) GROUP BY pr ->> '$.url' HAVING min(rank) = 2 ORDER BY slug, pr ->> '$.number'`, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	refs := []PRRef{}
	for rows.Next() {
		var t Task
		var pr string
		if err := rows.Scan(&t.Slug, &t.Title, &pr); err != nil {
			return nil, err
		}
		refs = append(refs, PRRef{Addr: t.Addr(), Title: t.Title, PR: json.RawMessage(pr)})
	}
	return refs, rows.Err()
}

// subtree returns the task with slug and all its descendants.
func (s *Service) subtree(ctx context.Context, slug string) ([]Task, error) {
	return s.query(ctx, `WHERE t.slug = ? OR t.slug LIKE ? || '--%' ORDER BY t.slug`, slug, slug)
}

func (s *Service) get(ctx context.Context, a tree.Addr) (tree.Node, error) {
	t, err := s.Lookup(ctx, a)
	if err != nil {
		return tree.Node{}, err
	}
	files, err := s.artifactFiles(ctx, t)
	if err != nil {
		return tree.Node{}, err
	}
	prs, err := s.subPRs(ctx, t.Slug)
	if err != nil {
		return tree.Node{}, err
	}
	linked, err := s.linkedPRs(ctx, t.Slug)
	if err != nil {
		return tree.Node{}, err
	}
	fields := map[string]any{
		"prs": prs, "linkedPrs": linked, "slug": t.Slug, "branch": t.Branch, "base": t.Base, "status": t.Status, "stage": t.Stage, "worktree": t.Worktree,
		"artifacts": t.Artifacts, "artifactFiles": files, "project": string(t.project()), "parent": t.parent(),
		"createdBy": t.CreatedBy, "link": t.Link, "pr": t.PR, "shortcuts": t.Shortcuts,
	}
	if t.Status != "archived" {
		if st, ok := gitx.Field(ctx, s.tree, t.Addr(), t.Worktree, "status", func(ctx context.Context) (gitx.Status, error) {
			return gitx.StatusOf(ctx, t.Worktree)
		}); ok {
			fields["git"] = st
		}
	}
	return tree.Node{Title: t.Title, Fields: fields}, nil
}

func (s *Service) children(ctx context.Context, a tree.Addr) ([]tree.Summary, error) {
	slug := strings.ReplaceAll(a.Path(), "/", "--")
	subs, err := s.query(ctx, `WHERE t.parent_id = (SELECT id FROM tasks WHERE slug = ?) ORDER BY t.position, t.id`, slug)
	if err != nil {
		return nil, err
	}
	list := summaries(subs)
	if slug != rootOf(slug) {
		return list, nil
	}
	files, err := s.listArtifacts(slug)
	return append(list, files...), err
}

func (s *Service) projectTasks(ctx context.Context, a tree.Addr) ([]tree.Summary, error) {
	roots, err := s.query(ctx, `WHERE p.name = ? AND t.parent_id IS NULL ORDER BY t.position, t.id`, a.Path())
	return summaries(roots), err
}

func (s *Service) looseTasks(ctx context.Context, _ tree.Addr) ([]tree.Summary, error) {
	roots, err := s.query(ctx, `WHERE t.project_id IS NULL AND t.parent_id IS NULL ORDER BY t.position, t.id`)
	return summaries(roots), err
}

// detach archives the live tasks of project, then unlinks all its tasks from it so it can be removed.
func (s *Service) detach(ctx context.Context, project string) error {
	live, err := s.query(ctx, `WHERE p.name = ? AND t.status != 'archived' ORDER BY t.slug`, project)
	if err != nil {
		return err
	}
	for _, t := range live {
		if _, err := s.archive(ctx, tree.Node{Addr: t.Addr()}, nil, tree.Actor{}); err != nil {
			return err
		}
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET project_id = NULL WHERE project_id = (SELECT id FROM projects WHERE name = ?)`, project); err != nil {
		return err
	}
	s.tree.Changed("app")
	return nil
}

func summaries(list []Task) []tree.Summary {
	out := make([]tree.Summary, len(list))
	for i, t := range list {
		out[i] = tree.Summary{Addr: t.Addr(), Kind: "task", Title: t.Title, Status: t.Status, Stage: t.Stage}
	}
	return out
}

// newTask is what create inserts and checks out.
type newTask struct {
	project, slug, title, branch, base, start string
	parentID                                  any
	by                                        tree.Actor
}

func (s *Service) createTask(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct{ Title, Prompt, Slug, Base, Branch string }
	json.Unmarshal(args, &a)
	title := strings.TrimSpace(a.Title)
	var kind string
	if strings.TrimSpace(a.Prompt) != "" && (title == "" || a.Slug == "" && a.Branch == "") {
		var generated string
		kind, generated = s.name(ctx, a.Prompt)
		title = cmp.Or(title, generated, truncate(firstLine(a.Prompt), 60))
	}
	title = cmp.Or(title, "Task")
	repo := n.Fields["path"].(string)
	slug := slugify(a.Slug)
	branch := cmp.Or(a.Branch, slug)
	if a.Slug == "" {
		var err error
		if slug, err = s.newSlug(ctx, title); err != nil {
			return tree.Result{}, err
		}
		branch = cmp.Or(a.Branch, branchName(ctx, repo, kind, slug))
	}
	base := cmp.Or(a.Base, n.Fields["defaultBranch"].(string))
	start := base
	if gitx.RefExists(ctx, repo, "origin/"+base) {
		start = "origin/" + base
	}
	return s.create(ctx, newTask{project: n.Title, slug: slug, title: title, branch: branch, base: base, start: start, by: by})
}

// name returns the kind of work prompt describes and a title for it, both empty when they cannot be generated.
func (s *Service) name(ctx context.Context, prompt string) (kind, title string) {
	if s.o.Name == nil {
		return "", ""
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	kind, title, err := s.o.Name(ctx, prompt)
	if err != nil {
		slog.Warn("name task", "err", err)
		return "", ""
	}
	return kind, truncate(title, 80)
}

// branchName returns kind/slug, or slug alone without a kind or when a branch named kind leaves no room for kind/ in repo.
func branchName(ctx context.Context, repo, kind, slug string) string {
	if kind == "" || gitx.RefExists(ctx, repo, "refs/heads/"+kind) || gitx.RefExists(ctx, repo, "refs/remotes/origin/"+kind) {
		return slug
	}
	return kind + "/" + slug
}

func firstLine(s string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(s), "\n")
	return strings.TrimSpace(line)
}

func truncate(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n]) + "…"
	}
	return s
}

func (s *Service) quickTask(ctx context.Context, _ tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct{ Title, Prompt, Slug string }
	json.Unmarshal(args, &a)
	if err := projects.EnsureQuick(ctx, s.db, filepath.Join(s.o.Home, "scratch")); err != nil {
		return tree.Result{}, err
	}
	s.tree.Changed("app")
	n, err := s.tree.Get(ctx, by, "project:"+projects.Quick, 0)
	if err != nil {
		return tree.Result{}, err
	}
	title := strings.TrimSpace(a.Title)
	if a.Prompt == "" {
		title = cmp.Or(title, "Quick session")
	}
	args, _ = json.Marshal(map[string]string{"title": title, "prompt": a.Prompt, "slug": a.Slug})
	return s.createTask(ctx, n, args, by)
}

func (s *Service) createSubtask(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct{ Name, Base string }
	json.Unmarshal(args, &a)
	parent, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	name := slugify(a.Name)
	base := parent.Branch
	if a.Base != "" {
		base = a.Base
		if sibling, err := s.Lookup(ctx, AddrOf(parent.Slug+"--"+slugify(a.Base))); err == nil {
			base = sibling.Branch
		}
	}
	return s.create(ctx, newTask{project: parent.Project, parentID: parent.ID, slug: parent.Slug + "--" + name, title: a.Name,
		branch: parent.Branch + "-" + name, base: base, start: base, by: by})
}

// create inserts the task and checks out its worktree, finishing or undoing both even when the caller goes away.
func (s *Service) create(ctx context.Context, nt newTask) (tree.Result, error) {
	ctx = context.WithoutCancel(ctx)
	worktree := filepath.Join(s.o.Home, "worktrees", nt.project, nt.slug)
	var stage string
	if list := s.stages(); len(list) > 0 {
		stage = list[0]
	}
	res, err := s.db.ExecContext(ctx, `INSERT INTO tasks (slug, parent_id, root_id, project_id, title, branch, base_ref, worktree, created_by, stage, position)
		VALUES (?, ?, (SELECT root_id FROM tasks WHERE id = ?), (SELECT id FROM projects WHERE name = ?), ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM tasks))`,
		nt.slug, nt.parentID, nt.parentID, nt.project, nt.title, nt.branch, nt.base, worktree, nt.by.String(), stage)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return tree.Result{}, fmt.Errorf("task %s already exists", AddrOf(nt.slug))
		}
		return tree.Result{}, err
	}
	id, _ := res.LastInsertId()
	s.db.ExecContext(ctx, `UPDATE tasks SET root_id = id WHERE id = ? AND root_id IS NULL`, id)
	var repo string
	s.db.QueryRowContext(ctx, `SELECT path FROM projects WHERE name = ?`, nt.project).Scan(&repo)
	err = os.MkdirAll(s.artifactsDir(rootOf(nt.slug)), 0o755)
	if err == nil {
		err = gitx.AddWorktree(ctx, repo, worktree, nt.branch, nt.start)
	}
	if err != nil {
		s.db.ExecContext(ctx, `DELETE FROM tasks WHERE id = ?`, id)
		s.tree.Changed(Task{Slug: nt.slug, Project: nt.project}.parent())
		return tree.Result{}, err
	}
	return tree.Result{
		Addr:    AddrOf(nt.slug),
		Message: fmt.Sprintf("created %s on branch %s from %s", AddrOf(nt.slug), nt.branch, nt.start),
		Data:    map[string]string{"branch": nt.branch, "worktree": worktree, "artifacts": s.artifactsDir(rootOf(nt.slug))},
	}, nil
}

// newSlug returns a short unique slug for a task titled title: its words, at most 40 bytes, and four random characters.
func (s *Service) newSlug(ctx context.Context, title string) (string, error) {
	prefix := slugify(title)
	if len(prefix) > 40 {
		end := strings.LastIndexByte(prefix[:41], '-')
		if end < 0 {
			end = 40
		}
		prefix = prefix[:end]
	}
	for range 8 {
		slug := prefix + "-" + strings.ToLower(rand.Text()[:4])
		var n int
		if err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM tasks WHERE slug = ?`, slug).Scan(&n); err != nil || n == 0 {
			return slug, err
		}
	}
	return "", fmt.Errorf("no free slug for %q", title)
}

// slugify lowercases s and joins its runs of letters and digits with single dashes, at most 48 bytes.
func slugify(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(s) {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			b.WriteRune(r)
			dash = false
		} else {
			dash = true
		}
	}
	slug := b.String()
	if len(slug) > 48 {
		slug = strings.TrimRight(slug[:48], "-")
	}
	return cmp.Or(slug, "task")
}

func (s *Service) setStatus(status string) func(context.Context, tree.Node, json.RawMessage, tree.Actor) (tree.Result, error) {
	return func(ctx context.Context, n tree.Node, _ json.RawMessage, _ tree.Actor) (tree.Result, error) {
		t, err := s.Lookup(ctx, n.Addr)
		if err != nil {
			return tree.Result{}, err
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET status = ? WHERE id = ?`, status, t.ID); err != nil {
			return tree.Result{}, err
		}
		s.tree.Changed(t.parent())
		return tree.Result{Message: fmt.Sprintf("%s is %s", t.Addr(), status)}, nil
	}
}

func (s *Service) reopen(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	t, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	if _, err := os.Stat(t.Worktree); errors.Is(err, os.ErrNotExist) {
		if err := gitx.AddWorktree(ctx, t.ProjectPath, t.Worktree, t.Branch, ""); err != nil {
			return tree.Result{}, err
		}
	}
	return s.setStatus("active")(ctx, n, args, by)
}

func (s *Service) archive(ctx context.Context, n tree.Node, _ json.RawMessage, _ tree.Actor) (tree.Result, error) {
	t, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	list, err := s.subtree(ctx, t.Slug)
	if err != nil {
		return tree.Result{}, err
	}
	type archived struct {
		Addr   tree.Addr `json:"addr"`
		Status string    `json:"status"`
	}
	var done []archived
	changed := []tree.Addr{t.parent()}
	defer func() { s.tree.Changed(changed...) }()
	for _, sub := range slices.Backward(list) {
		if sub.Status == "archived" {
			continue
		}
		done = slices.Insert(done, 0, archived{sub.Addr(), sub.Status})
		if _, err := os.Stat(sub.Worktree); err == nil {
			if err := gitx.RemoveWorktree(ctx, sub.ProjectPath, sub.Worktree); err != nil {
				return tree.Result{}, err
			}
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE tasks SET status = 'archived' WHERE id = ?`, sub.ID); err != nil {
			return tree.Result{}, err
		}
		changed = append(changed, sub.Addr())
	}
	return tree.Result{
		Message: fmt.Sprintf("archived %d task(s); branches and artifacts kept", len(done)),
		Data:    map[string][]archived{"archived": done},
	}, nil
}

// remove archives the task and its sub-tasks, then deletes every row about them.
func (s *Service) remove(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	t, err := s.Lookup(ctx, n.Addr)
	if err != nil {
		return tree.Result{}, err
	}
	list, err := s.subtree(ctx, t.Slug)
	if err != nil {
		return tree.Result{}, err
	}
	if _, err := s.archive(ctx, n, args, by); err != nil {
		return tree.Result{}, err
	}
	if err := s.deleteRows(ctx, t.Slug); err != nil {
		return tree.Result{}, err
	}
	removed := make([]tree.Addr, len(list))
	for i, sub := range list {
		removed[i] = sub.Addr()
	}
	s.tree.Changed(append([]tree.Addr{t.parent()}, removed...)...)
	return tree.Result{
		Message: fmt.Sprintf("removed %d task(s); branches and artifacts kept", len(removed)),
		Data:    map[string][]tree.Addr{"removed": removed},
	}, nil
}

// deleteRows deletes the task slug, its sub-tasks and everything recorded about them, or nothing on error.
func (s *Service) deleteRows(ctx context.Context, slug string) error {
	const (
		inTasks    = ` IN (SELECT id FROM tasks WHERE slug = ?1 OR slug LIKE ?1 || '--%')`
		inSessions = ` IN (SELECT id FROM sessions WHERE task_id` + inTasks + `)`
	)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, rows := range []string{
		`session_events WHERE session_id` + inSessions,
		`approvals WHERE session_id` + inSessions,
		`artifact_sessions WHERE task_id` + inTasks + ` OR session_id` + inSessions,
		`sessions WHERE task_id` + inTasks,
		`comments WHERE task_id` + inTasks,
		`workflow_runs WHERE task_id` + inTasks,
		`task_prs WHERE task_id` + inTasks,
		`tasks WHERE id` + inTasks,
	} {
		if _, err := tx.ExecContext(ctx, `DELETE FROM `+rows, slug); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// open returns an action that opens the folder in the task's field with the target app.
func (s *Service) open(field string) func(context.Context, tree.Node, json.RawMessage, tree.Actor) (tree.Result, error) {
	return func(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
		var a struct{ Target string }
		json.Unmarshal(args, &a)
		dir := n.Fields[field].(string)
		argv := map[string][]string{
			"terminal": {"-a", s.o.Apps.Terminal, dir},
			"editor":   {"-a", s.o.Apps.Editor, dir},
			"finder":   {dir},
		}[a.Target]
		if err := s.o.Open(ctx, argv...); err != nil {
			return tree.Result{}, err
		}
		return tree.Result{Message: "opened " + dir + " in " + a.Target}, nil
	}
}
