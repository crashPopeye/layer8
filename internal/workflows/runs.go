package workflows

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/tree"
)

// run is a workflow running on one task. Sub-tasks belong to the run of their nearest ancestor.
type run struct {
	TaskID    int64
	Slug      string
	Workflow  string
	Steps     []Step
	Step      int
	Status    string
	Autopilot bool
	Entries   []*entry
	Past      [][]*entry
}

// entry is the work of the current step on one task: the run's own task, or one sub-task when the step fans out.
type entry struct {
	Task    string `json:"task"`
	State   string `json:"state"`
	Session string `json:"session,omitempty"`
	After   string `json:"after,omitempty"`
	Error   string `json:"error,omitempty"`
}

const (
	stateRunning = "running"
	stateWaiting = "waiting"
	stateDone    = "done"
	stateStopped = "stopped"
	statePending = "pending"
	stateFailed  = "failed"
)

func (r *run) step() Step { return r.Steps[r.Step] }

func (r *run) owner() tree.Addr { return taskAddr(r.Slug) }

func (r *run) active() bool { return r.Status == stateRunning || r.Status == stateWaiting }

func (r *run) entry(slug string) *entry {
	i := slices.IndexFunc(r.Entries, func(e *entry) bool { return e.Task == slug })
	if i < 0 {
		return nil
	}
	return r.Entries[i]
}

func taskAddr(slug string) tree.Addr { return tree.Addr("task:" + strings.ReplaceAll(slug, "--", "/")) }

func slugOf(a tree.Addr) string { return strings.ReplaceAll(a.Path(), "/", "--") }

var runActions = []string{"run-workflow", "advance", "next-step", "set-autopilot", "stop-workflow"}

func (s *Service) registerRuns() {
	s.tree.Extend("task",
		tree.Action{Name: "run-workflow", Help: "Run a workflow on this task, starting its first step", Run: s.runWorkflow,
			When: func(n tree.Node) bool { return n.Fields["status"] == "active" && !ownsActive(n) },
			Args: json.RawMessage(`{"type":"object","required":["workflow"],"properties":{
				"workflow":{"type":"string","description":"Workflow name, from the workflow:<name> children of app"},
				"autopilot":{"type":"boolean","description":"Start each next step as soon as the previous one finishes, instead of waiting for next-step"},
				"prompt":{"type":"string","description":"First message for step 1's session, sent after /<skill>"},
				"pastes":{"type":"array","items":{"type":"object","required":["start","end"],"properties":{"start":{"type":"integer"},"end":{"type":"integer"}}},"description":"Pasted spans of the prompt, in UTF-16 code units, shown collapsed in the transcript"}}}`)},
		tree.Action{Name: "advance", Help: "Mark the current workflow step finished here; called by a workflow skill when its work is done", Run: s.advance,
			When: workflowStatus(stateRunning),
			Args: json.RawMessage(`{"type":"object","properties":{"step":{"type":"string","description":"Step expected to be current; nothing happens if another step is"}}}`)},
		tree.Action{Name: "next-step", Help: "Start the workflow's next step", Run: s.nextStep, When: workflowStatus(stateWaiting)},
		tree.Action{Name: "set-autopilot", Help: "Turn autopilot on or off for the running workflow", Run: s.setAutopilot,
			When: workflowStatus(stateRunning, stateWaiting),
			Args: json.RawMessage(`{"type":"object","required":["autopilot"],"properties":{"autopilot":{"type":"boolean"}}}`)},
		tree.Action{Name: "stop-workflow", Help: "Stop the workflow; its sessions keep running", Run: s.stop, When: workflowStatus(stateRunning, stateWaiting)},
	)
	s.tree.AddFields("task", s.fields)
	s.tree.Wrap("task", "remove", s.thenDrop)
}

// thenDrop makes remove take the removed sub-task out of the workflow step running above it.
func (s *Service) thenDrop(remove tree.Action) tree.Action {
	run := remove.Run
	remove.Run = func(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
		res, err := run(ctx, n, args, by)
		if err != nil {
			return res, err
		}
		if err := s.drop(context.WithoutCancel(ctx), slugOf(n.Addr), by); err != nil {
			slog.Warn("workflow not updated after removing a task", "task", n.Addr, "err", err)
		}
		return res, nil
	}
	return remove
}

// drop removes the entry of slug from the running step that has it, and moves that run on unless the step is left empty.
func (s *Service) drop(ctx context.Context, slug string, by tree.Actor) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.runs(ctx, slug)
	if err != nil {
		return err
	}
	i := slices.IndexFunc(list, func(r *run) bool { return r.Status == stateRunning && r.entry(slug) != nil })
	if i < 0 {
		return nil
	}
	r := list[i]
	r.Entries = slices.DeleteFunc(r.Entries, func(e *entry) bool { return e.Task == slug })
	if len(r.Entries) > 0 {
		if _, err := s.proceed(ctx, r, by, first{}); err != nil {
			return err
		}
	}
	return s.save(ctx, r, by)
}

func workflowField(n tree.Node) map[string]any {
	w, _ := n.Fields["workflow"].(map[string]any)
	return w
}

func workflowStatus(statuses ...string) func(tree.Node) bool {
	return func(n tree.Node) bool {
		status, _ := workflowField(n)["status"].(string)
		return slices.Contains(statuses, status)
	}
}

func ownsActive(n tree.Node) bool {
	w := workflowField(n)
	return w != nil && w["task"] == n.Addr && (w["status"] == stateRunning || w["status"] == stateWaiting)
}

// runs returns the runs on slug and its ancestors, nearest first.
func (s *Service) runs(ctx context.Context, slug string) ([]*run, error) {
	var chain []any
	for p := slug; ; {
		chain = append(chain, p)
		i := strings.LastIndex(p, "--")
		if i < 0 {
			break
		}
		p = p[:i]
	}
	rows, err := s.db.QueryContext(ctx, `SELECT r.task_id, t.slug, r.workflow, r.steps, r.step, r.status, r.autopilot, r.entries, r.past
		FROM workflow_runs r JOIN tasks t ON t.id = r.task_id WHERE t.slug IN (?`+strings.Repeat(",?", len(chain)-1)+`)
		ORDER BY length(t.slug) DESC`, chain...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []*run
	for rows.Next() {
		var r run
		var steps, entries, past string
		if err := rows.Scan(&r.TaskID, &r.Slug, &r.Workflow, &steps, &r.Step, &r.Status, &r.Autopilot, &entries, &past); err != nil {
			return nil, err
		}
		if err := errors.Join(json.Unmarshal([]byte(steps), &r.Steps), json.Unmarshal([]byte(entries), &r.Entries),
			json.Unmarshal([]byte(past), &r.Past)); err != nil {
			return nil, err
		}
		list = append(list, &r)
	}
	return list, rows.Err()
}

// current returns the nearest active run over slug, or else the nearest run, or nil.
func (s *Service) current(ctx context.Context, slug string) (*run, error) {
	list, err := s.runs(ctx, slug)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	if i := slices.IndexFunc(list, (*run).active); i >= 0 {
		return list[i], nil
	}
	return list[0], nil
}

func (s *Service) save(ctx context.Context, r *run, by tree.Actor) error {
	steps, _ := json.Marshal(r.Steps)
	entries, _ := json.Marshal(r.Entries)
	past, _ := json.Marshal(r.Past)
	_, err := s.db.ExecContext(ctx, `INSERT INTO workflow_runs (task_id, workflow, steps, step, status, autopilot, entries, past, created_by)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (task_id) DO UPDATE SET workflow = excluded.workflow, steps = excluded.steps, step = excluded.step,
			status = excluded.status, autopilot = excluded.autopilot, entries = excluded.entries, past = excluded.past,
			updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
		r.TaskID, r.Workflow, steps, r.Step, r.Status, r.Autopilot, entries, past, by.String())
	if err != nil {
		return err
	}
	changed := []tree.Addr{r.owner()}
	for _, e := range r.Entries {
		changed = append(changed, taskAddr(e.Task))
	}
	s.tree.Changed(changed...)
	return nil
}

func (s *Service) fields(ctx context.Context, n tree.Node) (map[string]any, error) {
	r, err := s.current(ctx, slugOf(n.Addr))
	if err != nil || r == nil {
		return nil, err
	}
	steps := make([]StepRun, len(r.Steps))
	for i, st := range r.Steps {
		steps[i] = StepRun{Step: st, Progress: progress(r.stepEntries(i))}
	}
	next := ""
	if r.Status == stateWaiting {
		next = r.Steps[r.Step+1].Name
	}
	return map[string]any{"workflow": map[string]any{
		"name": r.Workflow, "task": r.owner(), "steps": steps, "step": r.step().Name, "status": r.Status,
		"autopilot": r.Autopilot, "next": next, "progress": progress(r.Entries),
	}}, nil
}

// StepRun is one step of a run as the task's workflow field shows it: the step and its work, keyed by task address.
type StepRun struct {
	Step
	Progress map[string]Progress `json:"progress"`
}

// Progress is the work of a step on one task.
type Progress struct {
	State   string `json:"state"`
	Session string `json:"session"`
	Error   string `json:"error"`
}

func progress(entries []*entry) map[string]Progress {
	m := map[string]Progress{}
	for _, e := range entries {
		m[string(taskAddr(e.Task))] = Progress{State: e.State, Session: e.Session, Error: e.Error}
	}
	return m
}

// stepEntries returns the entries of step i: kept history before the current step, none after it.
func (r *run) stepEntries(i int) []*entry {
	switch {
	case i == r.Step:
		return r.Entries
	case i < len(r.Past):
		return r.Past[i]
	}
	return nil
}

func (s *Service) runWorkflow(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct {
		Workflow  string
		Autopilot bool
		Prompt    string
		Pastes    json.RawMessage
	}
	json.Unmarshal(args, &a)
	w, err := s.find(a.Workflow)
	if err != nil {
		return tree.Result{}, err
	}
	if w.Err != nil {
		return tree.Result{}, w.Err
	}
	if !slices.ContainsFunc(n.Actions, func(a tree.Action) bool { return a.Name == "start-session" }) {
		return tree.Result{}, fmt.Errorf("%s cannot start sessions", n.Addr)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var id int64
	if err := s.db.QueryRowContext(ctx, `SELECT id FROM tasks WHERE slug = ?`, slugOf(n.Addr)).Scan(&id); err != nil {
		return tree.Result{}, err
	}
	r := &run{TaskID: id, Slug: slugOf(n.Addr), Workflow: w.Name, Steps: w.Steps, Status: stateRunning, Autopilot: a.Autopilot}
	if err := s.enterStep(ctx, r); err != nil {
		return tree.Result{}, err
	}
	msg, err := s.proceed(ctx, r, by, first{Prompt: a.Prompt, Pastes: a.Pastes})
	if err != nil {
		return tree.Result{}, err
	}
	addr := n.Addr
	if i := slices.IndexFunc(r.Entries, func(e *entry) bool { return e.Session != "" }); i >= 0 {
		addr = tree.Addr("session:" + r.Entries[i].Session)
	}
	return tree.Result{Addr: addr, Message: fmt.Sprintf("running workflow %s on %s: %s", w.Name, n.Addr, msg)}, s.save(ctx, r, by)
}

func (s *Service) setAutopilot(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct{ Autopilot bool }
	json.Unmarshal(args, &a)
	s.mu.Lock()
	defer s.mu.Unlock()
	r, err := s.current(ctx, slugOf(n.Addr))
	if err != nil {
		return tree.Result{}, err
	}
	if r == nil || !r.active() {
		return tree.Result{}, errors.New("no workflow is running")
	}
	r.Autopilot = a.Autopilot
	return tree.Result{Addr: r.owner(), Message: fmt.Sprintf("autopilot %t on workflow %s", a.Autopilot, r.Workflow)}, s.save(ctx, r, by)
}

// enterStep keeps the previous step's entries and fills the current step's.
func (s *Service) enterStep(ctx context.Context, r *run) error {
	if r.Step > 0 {
		for len(r.Past) < r.Step {
			r.Past = append(r.Past, nil)
		}
		r.Past[r.Step-1] = r.Entries
	}
	r.Entries = []*entry{{Task: r.Slug, State: statePending}}
	if r.step().Fanout == "subtasks" {
		subs, err := s.subtasks(ctx, r.Slug)
		if err != nil {
			return err
		}
		if len(subs) > 0 {
			r.Entries = subs
		}
	}
	return nil
}

// subtasks returns an entry per active direct sub-task of slug, each after the sibling whose branch it is stacked on.
func (s *Service) subtasks(ctx context.Context, slug string) ([]*entry, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT slug, branch, base_ref FROM tasks
		WHERE parent_id = (SELECT id FROM tasks WHERE slug = ?) AND status = 'active' ORDER BY id`, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []*entry
	bases := map[string]string{}
	branches := map[string]string{}
	for rows.Next() {
		var child, branch, base string
		if err := rows.Scan(&child, &branch, &base); err != nil {
			return nil, err
		}
		list = append(list, &entry{Task: child, State: statePending})
		bases[child], branches[branch] = base, child
	}
	for _, e := range list {
		e.After = branches[bases[e.Task]]
	}
	return list, rows.Err()
}

// first is the first message of a workflow's step 1, given to run-workflow.
// Pastes stays raw JSON: start-session checks it.
type first struct {
	Prompt string
	Pastes json.RawMessage
}

// startReady starts every pending entry whose predecessor is done, in stack order:
// a session for a skill step, or the action itself, which finishes the entry, for an action step.
func (s *Service) startReady(ctx context.Context, r *run, by tree.Actor, f first) string {
	st := r.step()
	var started []string
	for more := true; more; {
		more = false
		for _, e := range r.Entries {
			if e.State != statePending || (e.After != "" && r.entry(e.After) != nil && r.entry(e.After).State != stateDone) {
				continue
			}
			res := s.tree.Do(ctx, by, []tree.Op{st.op(taskAddr(e.Task), f)})[0]
			switch {
			case !res.OK:
				e.State, e.Error = stateFailed, res.Message
				started = append(started, fmt.Sprintf("%s failed: %s", taskAddr(e.Task), res.Message))
			case st.Action != "":
				e.State, more = stateDone, true
				started = append(started, st.Action+" on "+string(taskAddr(e.Task)))
			default:
				e.State, e.Session = stateRunning, res.Addr.Path()
				started = append(started, string(res.Addr)+" in "+string(taskAddr(e.Task)))
			}
		}
	}
	msg := "step " + st.Name
	if len(started) > 0 {
		msg += " started " + strings.Join(started, ", ")
	}
	if n := countState(r, statePending); n > 0 {
		msg += fmt.Sprintf("; %d waiting for the task they are stacked on", n)
	}
	return msg
}

// op is the operation that starts st on target, with f as the session's first message.
func (st Step) op(target tree.Addr, f first) tree.Op {
	if st.Action != "" {
		args, _ := json.Marshal(st.Args)
		return tree.Op{Target: target, Action: st.Action, Args: args}
	}
	// Empty fields are left out so start-session applies its own defaults.
	args := map[string]any{}
	for k, v := range map[string]string{"skill": st.Skill, "harness": st.Harness, "model": st.Model, "effort": st.Effort, "title": st.Name, "prompt": f.Prompt} {
		if v != "" {
			args[k] = v
		}
	}
	if len(f.Pastes) > 0 && string(f.Pastes) != "null" {
		args["pastes"] = f.Pastes
	}
	out, _ := json.Marshal(args)
	return tree.Op{Target: target, Action: "start-session", Args: out}
}

func countState(r *run, state string) int {
	n := 0
	for _, e := range r.Entries {
		if e.State == state {
			n++
		}
	}
	return n
}

// finish marks entries done and moves the run on.
func (s *Service) finish(ctx context.Context, r *run, done []*entry, by tree.Actor) (string, error) {
	for _, e := range done {
		e.State = stateDone
	}
	return s.proceed(ctx, r, by, first{})
}

// proceed starts what can start now, and moves the run on when the whole step is done.
func (s *Service) proceed(ctx context.Context, r *run, by tree.Actor, f first) (string, error) {
	msg := s.startReady(ctx, r, by, f)
	if n := countState(r, stateDone); n < len(r.Entries) {
		if n > 0 {
			msg += fmt.Sprintf(": %d of %d done", n, len(r.Entries))
		}
		return msg, nil
	}
	finished := r.step().Name
	switch {
	case r.Step == len(r.Steps)-1:
		r.Status = stateDone
		return fmt.Sprintf("step %s done; workflow %s is complete", finished, r.Workflow), nil
	case r.Autopilot:
		r.Step++
		if err := s.enterStep(ctx, r); err != nil {
			return "", err
		}
		next, err := s.proceed(ctx, r, by, first{})
		return fmt.Sprintf("step %s done; autopilot: %s", finished, next), err
	default:
		r.Status = stateWaiting
		return fmt.Sprintf("step %s done; next step %s waits for next-step on %s", finished, r.Steps[r.Step+1].Name, r.owner()), nil
	}
}

func (s *Service) advance(ctx context.Context, n tree.Node, args json.RawMessage, by tree.Actor) (tree.Result, error) {
	var a struct{ Step string }
	json.Unmarshal(args, &a)
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.runs(ctx, slugOf(n.Addr))
	if err != nil {
		return tree.Result{}, err
	}
	r, done := pick(list, slugOf(n.Addr), by)
	if r == nil {
		return tree.Result{Message: fmt.Sprintf("%s is not working on a running workflow step here; nothing to advance", by)}, nil
	}
	if a.Step != "" && a.Step != r.step().Name {
		return tree.Result{Message: fmt.Sprintf("workflow %s is at step %s, not %s; nothing to advance", r.Workflow, r.step().Name, a.Step)}, nil
	}
	msg, err := s.finish(ctx, r, done, by)
	if err != nil {
		return tree.Result{}, err
	}
	return tree.Result{Addr: r.owner(), Message: msg}, s.save(ctx, r, by)
}

// pick returns the running run and the entries an advance by actor on slug finishes:
// a session finishes its own entry, anyone else finishes the entry of slug, or the whole step on the run's task.
func pick(list []*run, slug string, by tree.Actor) (*run, []*entry) {
	for _, r := range list {
		if r.Status != stateRunning {
			continue
		}
		if by.Kind == "session" {
			if i := slices.IndexFunc(r.Entries, func(e *entry) bool { return e.Session == by.ID && e.State == stateRunning }); i >= 0 {
				return r, r.Entries[i : i+1]
			}
			continue
		}
		if r.Slug == slug {
			return r, r.Entries
		}
		if e := r.entry(slug); e != nil {
			return r, []*entry{e}
		}
	}
	return nil, nil
}

func (s *Service) nextStep(ctx context.Context, n tree.Node, _ json.RawMessage, by tree.Actor) (tree.Result, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, err := s.current(ctx, slugOf(n.Addr))
	if err != nil {
		return tree.Result{}, err
	}
	if r == nil || r.Status != stateWaiting {
		return tree.Result{}, errors.New("no workflow is waiting for its next step")
	}
	r.Step++
	r.Status = stateRunning
	if err := s.enterStep(ctx, r); err != nil {
		return tree.Result{}, err
	}
	msg, err := s.proceed(ctx, r, by, first{})
	if err != nil {
		return tree.Result{}, err
	}
	return tree.Result{Addr: r.owner(), Message: msg}, s.save(ctx, r, by)
}

func (s *Service) stop(ctx context.Context, n tree.Node, _ json.RawMessage, by tree.Actor) (tree.Result, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, err := s.current(ctx, slugOf(n.Addr))
	if err != nil {
		return tree.Result{}, err
	}
	if r == nil || !r.active() {
		return tree.Result{}, errors.New("no workflow is running")
	}
	r.Status = stateStopped
	return tree.Result{Addr: r.owner(), Message: fmt.Sprintf("stopped workflow %s at step %s", r.Workflow, r.step().Name)}, s.save(ctx, r, by)
}
