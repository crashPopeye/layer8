package sessions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/crashPopeye/layer8/internal/harness"
	"github.com/crashPopeye/layer8/internal/tasks"
	"github.com/crashPopeye/layer8/internal/tree"
)

// run is the live side of a session: its agent process, or its place in the queue.
type run struct {
	id8      string
	proc     harness.Proc
	queued   bool
	pending  []harness.UserMessage
	waiting  []string
	inTurn   bool
	tasks    int
	waking   bool
	respond  map[int64]func(harness.Decision)
	after    string
	stale    bool
	idle     *time.Timer
	active   time.Time
	baseCost float64
	status   string
}

func newRun(id8 string, pending []harness.UserMessage) *run {
	return &run{id8: id8, pending: pending, respond: map[int64]func(harness.Decision){}, active: time.Now()}
}

func (r *run) state() string {
	switch {
	case r.queued:
		return "queued"
	case r.proc == nil:
		return "starting"
	case len(r.respond) > 0:
		return "waiting"
	case len(r.waiting) > 0 || r.inTurn || r.background():
		return "running"
	}
	return "idle"
}

func (r *run) idleLive() bool {
	return r.proc != nil && r.after == "" && len(r.waiting) == 0 && !r.inTurn && !r.background() && len(r.respond) == 0
}

// background reports whether work the agent started outlives its turn, or has just ended and is about to wake it.
func (r *run) background() bool { return r.tasks > 0 || r.waking }

// say records a user turn and delivers it, starting or queueing a process when the session has none.
// pastes go on the recorded event only: the agent gets msg as is. It returns the message id.
func (m *Manager) say(id8 string, msg harness.UserMessage, pastes []Paste, by tree.Actor) (string, error) {
	msg.ID = uuid.NewString()
	data := map[string]any{"id": msg.ID, "text": msg.Text, "by": by.String()}
	if len(msg.Files) > 0 {
		data["files"] = msg.Files
	}
	if len(msg.Images) > 0 {
		var images []map[string]any
		for _, img := range msg.Images {
			images = append(images, map[string]any{"mediaType": img.MediaType, "data": img.Data})
		}
		data["images"] = images
	}
	if len(pastes) > 0 {
		data["pastes"] = pastes
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.beingRemoved(m.taskSlug(id8)) {
		return "", errBeingRemoved
	}
	m.record(id8, harness.EventUser, data)
	r := m.runs[id8]
	switch {
	case r == nil:
		m.admit(newRun(id8, []harness.UserMessage{msg}))
		return msg.ID, nil
	case r.proc != nil && r.after == "":
		if err := r.proc.Send(msg); err != nil {
			return "", err
		}
		r.waiting = append(r.waiting, msg.ID)
		r.active = time.Now()
		if r.idle != nil {
			r.idle.Stop()
		}
	default:
		r.pending = append(r.pending, msg)
	}
	m.sync(r)
	return msg.ID, nil
}

// sendNow makes the agent take in the queued message id at once. A message still
// waiting for its process moves to the head of the line.
func (m *Manager) sendNow(ctx context.Context, id8, id string) error {
	m.mu.Lock()
	r := m.runs[id8]
	if r == nil {
		m.mu.Unlock()
		return errors.New("session has no queued message")
	}
	if i := slices.IndexFunc(r.pending, func(p harness.UserMessage) bool { return p.ID == id }); i >= 0 {
		msg := r.pending[i]
		r.pending = slices.Insert(slices.Delete(r.pending, i, i+1), 0, msg)
		m.mu.Unlock()
		return nil
	}
	if id == "" && len(r.waiting) > 0 {
		id = r.waiting[0]
	}
	if !slices.Contains(r.waiting, id) || r.proc == nil {
		m.mu.Unlock()
		return fmt.Errorf("message %q is not queued on session:%s", id, id8)
	}
	p := r.proc
	m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return p.SendNow(ctx, id)
}

// admit starts r when a slot is free, and otherwise queues it and closes the oldest idle process.
func (m *Manager) admit(r *run) {
	full := m.live() >= m.o.Max
	m.runs[r.id8] = r
	if !full {
		m.sync(r)
		go m.start(r)
		return
	}
	r.queued = true
	m.queue = append(m.queue, r)
	m.sync(r)
	var oldest *run
	for _, o := range m.runs {
		if o.idleLive() && (oldest == nil || o.active.Before(oldest.active)) {
			oldest = o
		}
	}
	if oldest != nil {
		m.closeRun(oldest, "idle")
	}
}

func (m *Manager) live() int { return len(m.runs) - len(m.queue) }

// Busy reports whether any session is queued, starting, running or waiting for an approval.
func (m *Manager) Busy() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.runs {
		if r.state() != "idle" {
			return true
		}
	}
	return false
}

// next starts queued runs while slots are free.
func (m *Manager) next() {
	for len(m.queue) > 0 && m.live() < m.o.Max {
		r := m.queue[0]
		m.queue = m.queue[1:]
		r.queued = false
		m.sync(r)
		go m.start(r)
	}
}

func (m *Manager) start(r *run) {
	p, cost, err := m.spawn(r)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.runs[r.id8] != r {
		if p != nil {
			go p.Close(m.o.Grace)
		}
		return
	}
	if err != nil {
		delete(m.runs, r.id8)
		status := "failed"
		if r.after == "done" {
			status = "done"
		}
		m.record(r.id8, harness.EventError, map[string]any{"message": err.Error()})
		m.setStatus(r.id8, status, err.Error())
		m.next()
		return
	}
	r.proc, r.baseCost = p, cost
	if r.after != "" {
		go p.Close(m.o.Grace)
		return
	}
	for _, msg := range r.pending {
		if p.Send(msg) == nil {
			r.waiting = append(r.waiting, msg.ID)
		}
	}
	r.pending = nil
	r.active = time.Now()
	m.sync(r)
}

// spawn starts the session's agent process in its task's worktree.
func (m *Manager) spawn(r *run) (harness.Proc, float64, error) {
	ctx := context.Background()
	s, err := m.load(ctx, r.id8)
	if err != nil {
		return nil, 0, err
	}
	t, err := m.tasks.Lookup(ctx, tasks.AddrOf(s.TaskSlug))
	if err != nil {
		return nil, 0, err
	}
	h, ok := m.o.Harnesses[s.Harness]
	if !ok {
		return nil, 0, fmt.Errorf("unknown harness %q", s.Harness)
	}
	allowed := []string{"ListMcpResourcesTool", "ReadMcpResourceTool"}
	if m.o.AutoApproveDo {
		allowed = append(allowed, "mcp__layer8__do")
	}
	ctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	p, err := h.Start(ctx, harness.StartOptions{
		Cwd: t.Worktree, AddDirs: []string{t.Artifacts}, Env: []string{"LAYER8_ARTIFACTS=" + t.Artifacts},
		Model: s.Model, Effort: s.Effort, PermissionMode: s.PermissionMode, ResumeID: s.HarnessSessionID, Fork: s.Fork,
		MCPURL: m.o.MCPURL, MCPHeaders: map[string]string{"Authorization": "Bearer " + m.o.Token, "X-Layer8-Session": r.id8},
		AllowedTools: allowed,
		AppendSystemPrompt: fmt.Sprintf("You are running inside layer8 as session:%s in %s. The task tree's shared artifacts folder is %s ($LAYER8_ARTIFACTS). "+
			"Every task in the tree writes there, so do not read it all: pick the files this step needs by name (`NN-<type>-<slug>.md`), and open others only when those refer to them or something is missing. "+
			"`artifactFiles` on layer8://here lists the files of this task and the tasks above it; list the folder to find the others. "+
			"Read the layer8://here MCP resource for your task and the actions you can apply with the layer8 do tool.", r.id8, t.Addr(), t.Artifacts),
	}, &sink{m: m, r: r, harness: s.Harness, root: t.Root(), artifacts: t.Artifacts, calls: map[string]call{}})
	return p, s.CostUSD, err
}

const startTimeout = 2 * time.Minute

// closeRun closes r's process; its status becomes after once the process exits.
func (m *Manager) closeRun(r *run, after string) {
	r.after = after
	if r.idle != nil {
		r.idle.Stop()
	}
	if r.proc != nil {
		go r.proc.Close(m.o.Grace)
	}
}

// release closes r's process when it is still live and idle.
func (m *Manager) release(r *run) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.runs[r.id8] == r && r.idleLive() {
		m.closeRun(r, "idle")
	}
}

// sync stores r's status when it changed.
func (m *Manager) sync(r *run) {
	if st := r.state(); st != r.status {
		r.status = st
		m.setStatus(r.id8, st, "")
	}
}

func (m *Manager) setStatus(id8, status, errMsg string) {
	if _, err := m.db.Exec(`UPDATE sessions SET status = ?, error = ? WHERE id8 = ?`, status, errMsg, id8); err != nil {
		slog.Warn("session status update failed", "session", id8, "err", err)
	}
	m.changed(id8)
}

func (m *Manager) changed(id8 string) {
	m.tree.Changed(addr(id8), tasks.AddrOf(m.taskSlug(id8)))
}

func (m *Manager) taskSlug(id8 string) string {
	var slug string
	m.db.QueryRow(`SELECT t.slug FROM sessions s JOIN tasks t ON t.id = s.task_id WHERE s.id8 = ?`, id8).Scan(&slug)
	return slug
}

// record stores a transcript event and streams it, publishing events in id order.
func (m *Manager) record(id8 string, typ harness.EventType, data map[string]any) {
	raw, err := json.Marshal(data)
	if err != nil {
		raw, _ = json.Marshal(map[string]any{"marshalError": err.Error()})
	}
	at := time.Now().UTC().Format(time.RFC3339Nano)
	m.recordMu.Lock()
	defer m.recordMu.Unlock()
	res, err := m.db.Exec(`INSERT INTO session_events (session_id, type, at, data) VALUES ((SELECT id FROM sessions WHERE id8 = ?), ?, ?, ?)`, id8, typ, at, raw)
	if err != nil {
		slog.Warn("session event insert failed", "session", id8, "err", err)
		return
	}
	id, _ := res.LastInsertId()
	m.flush(id8)
	m.publish(id8, Event{ID: id, Type: typ, At: at, Data: json.RawMessage(raw)})
}

const deltaWindow = 50 * time.Millisecond

// deltas holds a session's partial events until the next flush.
type deltas struct {
	events []Event
	timer  *time.Timer
}

// stream buffers a partial event; the buffer goes out after deltaWindow or before the next stored event.
func (m *Manager) stream(id8 string, e Event) {
	m.recordMu.Lock()
	defer m.recordMu.Unlock()
	d := m.deltas[id8]
	if d == nil {
		d = &deltas{timer: time.AfterFunc(deltaWindow, func() {
			m.recordMu.Lock()
			defer m.recordMu.Unlock()
			m.flush(id8)
		})}
		m.deltas[id8] = d
	}
	if n := len(d.events); n == 0 || !merge(&d.events[n-1], e) {
		d.events = append(d.events, e)
	}
}

// flush publishes the session's buffered partial events. The caller holds recordMu.
func (m *Manager) flush(id8 string) {
	d := m.deltas[id8]
	if d == nil {
		return
	}
	d.timer.Stop()
	delete(m.deltas, id8)
	m.publish(id8, d.events...)
}

// merge appends e's text to last when both are text fragments of the same type and parent.
func merge(last *Event, e Event) bool {
	a, _ := last.Data.(map[string]any)
	b, _ := e.Data.(map[string]any)
	at, aok := a["text"].(string)
	bt, bok := b["text"].(string)
	if last.Type != e.Type || !aok || !bok || a["parentToolUseId"] != b["parentToolUseId"] {
		return false
	}
	a["text"] = at + bt
	return true
}

func (m *Manager) publish(id8 string, events ...Event) {
	m.o.Publish("session", map[string]any{"session": id8, "events": events})
}

// closeSession ends the session: queued runs leave the queue, live processes are closed.
func (m *Manager) closeSession(id8 string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r := m.runs[id8]
	switch {
	case r == nil:
		m.setStatus(id8, "done", "")
	case r.queued:
		m.queue = slices.DeleteFunc(m.queue, func(q *run) bool { return q == r })
		delete(m.runs, id8)
		m.setStatus(id8, "done", "")
	default:
		r.pending = nil
		m.closeRun(r, "done")
	}
}

var errBeingRemoved = errors.New("the task is being removed")

// refuseNew keeps sessions of the task slug and its sub-tasks from starting until the returned function is called.
func (m *Manager) refuseNew(slug string) (allow func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.removing = append(m.removing, slug)
	return func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		i := slices.Index(m.removing, slug)
		m.removing = slices.Delete(m.removing, i, i+1)
	}
}

// beingRemoved reports whether the task slug or one above it is being removed; m.mu must be held.
func (m *Manager) beingRemoved(slug string) bool {
	return slices.ContainsFunc(m.removing, func(r string) bool { return slug == r || strings.HasPrefix(slug, r+"--") })
}

const closeTimeout = 30 * time.Second

// closeTree ends every session of the task slug and its sub-tasks, and waits for their processes to exit.
func (m *Manager) closeTree(ctx context.Context, slug string) error {
	open, err := m.openSessions(ctx, slug)
	if err != nil {
		return err
	}
	for _, id8 := range open {
		m.closeSession(id8)
	}
	for deadline := time.Now().Add(closeTimeout); len(open) > 0; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			return fmt.Errorf("%d session(s) are still stopping; try again in a moment", len(open))
		}
		if open, err = m.openSessions(ctx, slug); err != nil {
			return err
		}
	}
	return nil
}

func (m *Manager) openSessions(ctx context.Context, slug string) ([]string, error) {
	rows, err := m.db.QueryContext(ctx, `SELECT s.id8 FROM sessions s JOIN tasks t ON t.id = s.task_id
		WHERE (t.slug = ?1 OR t.slug LIKE ?1 || '--%') AND s.status != 'done'`, slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id8 string
		if err := rows.Scan(&id8); err != nil {
			return nil, err
		}
		ids = append(ids, id8)
	}
	return ids, rows.Err()
}

// interrupt denies pending approvals and stops the current turn.
func (m *Manager) interrupt(ctx context.Context, id8 string) error {
	m.mu.Lock()
	r := m.runs[id8]
	if r == nil || r.proc == nil {
		m.mu.Unlock()
		return errors.New("session has no running process")
	}
	for id, respond := range r.respond {
		respond(harness.Decision{Message: "The user interrupted."})
		m.db.Exec(`UPDATE approvals SET status = 'denied', decided_by = 'user' WHERE id = ?`, id)
		m.record(id8, harness.EventApproval, map[string]any{"approval": id, "decision": "deny", "message": "interrupted", "by": "user"})
	}
	clear(r.respond)
	p := r.proc
	m.sync(r)
	m.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return p.Interrupt(ctx)
}

// answer settles a pending approval. Only the user may answer.
func (m *Manager) answer(id8 string, approval int64, d harness.Decision, by tree.Actor) (int64, error) {
	if by.Kind != "user" {
		return 0, fmt.Errorf("only the user can answer approvals, not %s", by)
	}
	if approval == 0 {
		m.db.QueryRow(`SELECT coalesce(min(a.id), 0) FROM approvals a JOIN sessions s ON s.id = a.session_id WHERE s.id8 = ? AND a.status = 'pending'`, id8).Scan(&approval)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	r := m.runs[id8]
	var respond func(harness.Decision)
	if r != nil {
		respond = r.respond[approval]
		delete(r.respond, approval)
	}
	if respond == nil {
		return 0, fmt.Errorf("approval %d is not pending on session:%s", approval, id8)
	}
	decision, status := "deny", "denied"
	if d.Allow {
		decision, status = "allow", "allowed"
	}
	m.db.Exec(`UPDATE approvals SET status = ?, decided_by = ? WHERE id = ?`, status, by.String(), approval)
	m.record(id8, harness.EventApproval, map[string]any{"approval": approval, "decision": decision, "always": d.Always, "message": d.Message, "by": by.String()})
	respond(d)
	m.sync(r)
	return approval, nil
}

// restartAfterTurn makes a live session pick up new settings: now when idle, otherwise after its turn.
func (m *Manager) restartAfterTurn(id8 string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if r := m.runs[id8]; r != nil {
		r.stale = true
		if r.idleLive() {
			m.closeRun(r, "idle")
		}
	}
}

// sink receives one process's output. root is the task tree whose artifacts folder is at
// artifacts, and calls holds the running tool calls that may write there, by id.
type sink struct {
	m         *Manager
	r         *run
	harness   string
	root      string
	artifacts string
	calls     map[string]call
}

func (s *sink) OnEvent(e harness.Event) {
	m, id8 := s.m, s.r.id8
	if e.Type == harness.EventLimits {
		limits, _ := e.Data["limits"].([]harness.Limit)
		m.setLimits(s.harness, limits)
		return
	}
	if e.Partial {
		m.stream(id8, Event{Type: e.Type, Partial: true, Data: e.Data})
		return
	}
	if e.Type == harness.EventToolUse {
		s.began(e)
	}
	m.record(id8, e.Type, e.Data)
	switch {
	case e.Type == harness.EventToolResult:
		s.ended(e)
	case e.Type == harness.EventSystem && e.Data["subtype"] == "init":
		caps, _ := json.Marshal(map[string]any{"mcpServers": e.Data["mcp_servers"], "skills": e.Data["skills"],
			"slashCommands": e.Data["slash_commands"], "plugins": e.Data["plugins"]})
		m.db.Exec(`UPDATE sessions SET capabilities = ? WHERE id8 = ?`, caps, id8)
		m.saveHarnessID(id8, e.Data["session_id"])
		m.wake(s.r)
		m.changed(id8)
	case e.Type == harness.EventSystem && e.Data["subtype"] == "background_tasks_changed":
		running, _ := e.Data["tasks"].([]any)
		m.setTasks(s.r, len(running))
	case e.Type == harness.EventDelivered:
		m.delivered(s.r, e.Data["id"])
	case e.Type == harness.EventResult:
		m.endTurn(s.r, e.Data)
	}
}

func (m *Manager) saveHarnessID(id8 string, v any) {
	if hid, _ := v.(string); hid != "" {
		m.db.Exec(`UPDATE sessions SET harness_session_id = ?, fork = 0 WHERE id8 = ?`, hid, id8)
	}
}

func (m *Manager) delivered(r *run, id any) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r.waiting = slices.DeleteFunc(r.waiting, func(w string) bool { return w == id })
	r.inTurn = true
	m.sync(r)
}

func (m *Manager) endTurn(r *run, data map[string]any) {
	m.saveHarnessID(r.id8, data["sessionId"])
	m.mu.Lock()
	defer m.mu.Unlock()
	m.db.Exec(`UPDATE sessions SET cost_usd = ?, context_tokens = ?, context_window = COALESCE(NULLIF(?, 0), context_window) WHERE id8 = ?`,
		r.baseCost+number(data["costUsd"]), int(number(data["contextTokens"])), int(number(data["contextWindow"])), r.id8)
	r.inTurn = false
	m.rest(r)
	m.changed(r.id8)
	m.tree.Changed(usageAddr)
}

// rest closes r's process, now or after IdleAfter, when it has nothing left to do.
func (m *Manager) rest(r *run) {
	r.active = time.Now()
	if r.idleLive() {
		if r.idle != nil {
			r.idle.Stop()
		}
		if r.stale || len(m.queue) > 0 {
			m.closeRun(r, "idle")
		} else {
			r.idle = time.AfterFunc(m.o.IdleAfter, func() { m.release(r) })
		}
	}
	m.sync(r)
}

// wake marks r in a turn: a live agent announces each one, including those its background tasks start.
func (m *Manager) wake(r *run) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if r.proc == nil {
		return
	}
	r.inTurn = true
	m.sync(r)
}

// setTasks records how many background tasks r has. When the last one ends between turns,
// r keeps running for WakeAfter so the agent can resume.
func (m *Manager) setTasks(r *run, n int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if n == 0 && r.tasks > 0 && !r.inTurn {
		r.waking = true
		time.AfterFunc(m.o.WakeAfter, func() {
			m.mu.Lock()
			defer m.mu.Unlock()
			r.waking = false
			if m.runs[r.id8] == r {
				m.rest(r)
			}
		})
	}
	r.tasks = n
	m.sync(r)
}

func number(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	}
	return 0
}

func (s *sink) OnPermission(req harness.PermissionRequest, respond func(harness.Decision)) {
	m, id8 := s.m, s.r.id8
	raw, _ := json.Marshal(req)
	res, err := m.db.Exec(`INSERT INTO approvals (session_id, request) VALUES ((SELECT id FROM sessions WHERE id8 = ?), ?)`, id8, raw)
	if err != nil {
		respond(harness.Decision{Message: "layer8 could not record this approval: " + err.Error()})
		return
	}
	id, _ := res.LastInsertId()
	m.record(id8, harness.EventApproval, map[string]any{"approval": id, "tool": req.Tool, "input": req.Input,
		"description": req.Description, "toolUseId": req.ToolUseID, "decision": "pending"})
	m.mu.Lock()
	defer m.mu.Unlock()
	s.r.respond[id] = respond
	m.sync(s.r)
}

func (s *sink) OnExit(err error) {
	m, r := s.m, s.r
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.runs[r.id8] != r {
		return
	}
	delete(m.runs, r.id8)
	if r.idle != nil {
		r.idle.Stop()
	}
	m.db.Exec(`UPDATE approvals SET status = 'expired' WHERE session_id = (SELECT id FROM sessions WHERE id8 = ?) AND status = 'pending'`, r.id8)
	status, msg := "idle", ""
	switch {
	case r.after == "done":
		status = "done"
	case err != nil:
		status, msg = "failed", err.Error()
		m.record(r.id8, harness.EventError, map[string]any{"message": msg})
	}
	m.setStatus(r.id8, status, msg)
	m.next()
	if len(r.pending) > 0 {
		m.admit(newRun(r.id8, r.pending))
	}
}
