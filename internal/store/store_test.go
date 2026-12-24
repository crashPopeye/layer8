package store

import (
	"database/sql"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestOpenMigratesOnceAndReopens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layer8.db")
	for range 2 {
		db, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		var version int
		db.QueryRow(`PRAGMA user_version`).Scan(&version)
		if version != len(migrations) {
			t.Fatalf("user_version = %d, want %d", version, len(migrations))
		}
		var mode string
		db.QueryRow(`PRAGMA journal_mode`).Scan(&mode)
		if mode != "wal" {
			t.Fatalf("journal_mode = %q", mode)
		}
		for _, table := range []string{"projects", "actions_log"} {
			if _, err := db.Exec(`SELECT count(*) FROM ` + table); err != nil {
				t.Fatalf("%s: %v", table, err)
			}
		}
		db.Close()
	}
}

func TestPastDefaultsOnExistingRuns(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layer8.db")
	all := migrations
	migrations = all[:len(all)-1]
	db, err := Open(path)
	migrations = all
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`PRAGMA foreign_keys = OFF;
		INSERT INTO workflow_runs (task_id, workflow, steps, status, created_by) VALUES (1, 'quick-fix', '[]', 'running', 'user')`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var past string
	if err := db.QueryRow(`SELECT past FROM workflow_runs WHERE task_id = 1`).Scan(&past); err != nil || past != "[]" {
		t.Fatalf("past = %q, %v", past, err)
	}
}

func TestOpenSetsALegacyDatabaseAside(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layer8.db")
	old, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`CREATE TABLE projects (id INTEGER PRIMARY KEY, title TEXT)`); err != nil {
		t.Fatal(err)
	}
	old.Close()

	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`SELECT default_branch FROM projects`); err != nil {
		t.Fatalf("fresh schema: %v", err)
	}
	legacy, _ := sql.Open("sqlite", "file:"+path+".legacy")
	defer legacy.Close()
	if _, err := legacy.Exec(`SELECT title FROM projects`); err != nil {
		t.Fatalf("legacy database kept: %v", err)
	}
}

func TestTasksOutliveTheirProject(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layer8.db")
	all := migrations
	migrations = all[:len(all)-1]
	db, err := Open(path)
	migrations = all
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO projects (id, name, path, default_branch, created_by) VALUES (1, 'api', '/src/api', 'main', 'user');
		INSERT INTO tasks (id, slug, project_id, title, branch, base_ref, worktree, created_by, stage) VALUES (7, 'eng-1', 1, 'T', 'eng-1', 'main', '/wt', 'user', 'Todo');
		INSERT INTO sessions (id, id8, task_id, harness, title, created_by) VALUES ('s', 's', 7, 'claude', 'S', 'user')`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE tasks SET project_id = NULL; DELETE FROM projects`); err != nil {
		t.Fatal(err)
	}
	var stage string
	if err := db.QueryRow(`SELECT stage FROM tasks JOIN sessions ON sessions.task_id = tasks.id WHERE tasks.id = 7`).Scan(&stage); err != nil || stage != "Todo" {
		t.Fatalf("stage = %q, %v", stage, err)
	}
	if _, err := db.Exec(`DELETE FROM tasks`); err == nil {
		t.Fatal("sessions must still reference tasks")
	}
}

func TestBackfillsArtifactSessions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layer8.db")
	all := migrations
	i := slices.IndexFunc(all, func(m string) bool { return strings.HasPrefix(m, "CREATE TABLE artifact_sessions") })
	migrations = all[:i]
	db, err := Open(path)
	migrations = all
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO tasks (id, slug, parent_id, root_id, title, branch, base_ref, worktree, created_by) VALUES
			(1, 'eng-1', NULL, 1, 'T', 'b', 'main', '/wt', 'user'), (2, 'eng-1--pr1', 1, 1, 'T', 'b', 'main', '/wt', 'user');
		INSERT INTO sessions (id, id8, task_id, harness, title, created_by, created_at) VALUES
			('s1', 's1', 1, 'claude', 'S', 'user', '2026-01-02T00:00:00.000Z'), ('s2', 's2', 2, 'claude', 'S', 'user', '2026-01-02T00:00:00.000Z');
		INSERT INTO session_events (session_id, type, at, data) VALUES
			('s1', 'tool_use', '2026-01-02T01:00:00Z', '{"name":"Write","input":{"file_path":"/h/tasks/eng-1/01-plan.md"}}'),
			('s1', 'tool_use', '2026-01-02T01:01:00Z', '{"name":"Edit","input":{"file_path":"/h/tasks/eng-1/01-plan.md"}}'),
			('s2', 'tool_use', '2026-01-02T01:00:00Z', '{"name":"Edit","input":{"file_path":"/h/tasks/eng-1/notes/a.md"}}'),
			('s2', 'tool_use', '2026-01-02T01:00:00Z', '{"name":"Write","input":{"file_path":"/wt/main.go"}}'),
			('s2', 'tool_use', '2026-01-02T01:00:00Z', '{"name":"Read","input":{"file_path":"/h/tasks/eng-1/read.md"}}'),
			('s2', 'tool_use', '2026-01-01T01:00:00Z', '{"name":"Write","input":{"file_path":"/h/tasks/eng-1/copied.md"}}')`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var got string
	db.QueryRow(`SELECT group_concat(task_id || ' ' || path || ' ' || session_id, ', ') FROM (SELECT * FROM artifact_sessions ORDER BY path)`).Scan(&got)
	if want := "1 01-plan.md s1, 1 notes/a.md s2"; got != want {
		t.Fatalf("backfilled %q, want %q", got, want)
	}
}
