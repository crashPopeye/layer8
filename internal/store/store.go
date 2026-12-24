// Package store opens the layer8 SQLite database and keeps its schema current.
package store

import (
	"database/sql"
	"fmt"
	"log/slog"
	"os"

	_ "modernc.org/sqlite"
)

// migrations are the schema steps in order; the database's user_version counts those applied.
var migrations = []string{
	`CREATE TABLE projects (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL UNIQUE,
		path TEXT NOT NULL UNIQUE,
		default_branch TEXT NOT NULL,
		created_by TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);
	CREATE TABLE actions_log (
		id INTEGER PRIMARY KEY,
		at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
		actor_kind TEXT NOT NULL,
		actor_id TEXT NOT NULL,
		target TEXT NOT NULL,
		action TEXT NOT NULL,
		args TEXT NOT NULL,
		ok INTEGER NOT NULL,
		message TEXT NOT NULL
	);`,
	`CREATE TABLE tasks (
		id INTEGER PRIMARY KEY,
		slug TEXT NOT NULL UNIQUE,
		parent_id INTEGER REFERENCES tasks(id),
		root_id INTEGER REFERENCES tasks(id),
		project_id INTEGER NOT NULL REFERENCES projects(id),
		title TEXT NOT NULL,
		branch TEXT NOT NULL,
		base_ref TEXT NOT NULL,
		worktree TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'archived')),
		linear TEXT,
		pr TEXT,
		created_by TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);
	CREATE INDEX tasks_project ON tasks (project_id);
	CREATE INDEX tasks_parent ON tasks (parent_id);`,
	`CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		id8 TEXT NOT NULL UNIQUE,
		task_id INTEGER NOT NULL REFERENCES tasks(id),
		harness TEXT NOT NULL,
		model TEXT NOT NULL DEFAULT '',
		effort TEXT NOT NULL DEFAULT '',
		permission_mode TEXT NOT NULL DEFAULT '',
		harness_session_id TEXT NOT NULL DEFAULT '',
		fork INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('queued', 'starting', 'running', 'waiting', 'idle', 'done', 'failed')),
		title TEXT NOT NULL,
		skill TEXT NOT NULL DEFAULT '',
		workflow_step TEXT NOT NULL DEFAULT '',
		cost_usd REAL NOT NULL DEFAULT 0,
		context_tokens INTEGER NOT NULL DEFAULT 0,
		capabilities TEXT,
		error TEXT NOT NULL DEFAULT '',
		created_by TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);
	CREATE INDEX sessions_task ON sessions (task_id);
	CREATE TABLE session_events (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		session_id TEXT NOT NULL REFERENCES sessions(id),
		type TEXT NOT NULL,
		at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
		data TEXT NOT NULL
	);
	CREATE INDEX session_events_session ON session_events (session_id, id);
	CREATE TABLE approvals (
		id INTEGER PRIMARY KEY,
		session_id TEXT NOT NULL REFERENCES sessions(id),
		request TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'allowed', 'denied', 'expired')),
		decided_by TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);
	CREATE INDEX approvals_session ON approvals (session_id, status);`,
	`CREATE TABLE workflow_runs (
		task_id INTEGER PRIMARY KEY REFERENCES tasks(id),
		workflow TEXT NOT NULL,
		steps TEXT NOT NULL,
		step INTEGER NOT NULL DEFAULT 0,
		status TEXT NOT NULL CHECK (status IN ('running', 'waiting', 'done', 'stopped')),
		autopilot INTEGER NOT NULL DEFAULT 0,
		entries TEXT NOT NULL DEFAULT '[]',
		created_by TEXT NOT NULL,
		updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);`,
	`CREATE TABLE comments (
		id8 TEXT PRIMARY KEY,
		task_id INTEGER NOT NULL REFERENCES tasks(id),
		target TEXT NOT NULL CHECK (target IN ('artifact', 'diff')),
		path TEXT NOT NULL,
		line INTEGER NOT NULL DEFAULT 0,
		line_end INTEGER NOT NULL DEFAULT 0,
		side TEXT NOT NULL DEFAULT '',
		quote TEXT NOT NULL DEFAULT '',
		body TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sent', 'resolved')),
		reply TEXT NOT NULL DEFAULT '',
		author TEXT NOT NULL,
		resolved_by TEXT NOT NULL DEFAULT '',
		sent_to TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
	);
	CREATE INDEX comments_task ON comments (task_id, target, path);`,
	`ALTER TABLE tasks RENAME COLUMN linear TO link;
	UPDATE tasks SET link = json_object('url', json_extract(link, '$.url'), 'label', json_extract(link, '$.id')) WHERE link IS NOT NULL;`,
	`ALTER TABLE sessions ADD COLUMN context_window INTEGER NOT NULL DEFAULT 0;
	CREATE INDEX session_events_type_at ON session_events (type, at);`,
	`ALTER TABLE workflow_runs ADD COLUMN past TEXT NOT NULL DEFAULT '[]';`,
	`ALTER TABLE tasks ADD COLUMN shortcuts TEXT NOT NULL DEFAULT '[]';
	ALTER TABLE sessions ADD COLUMN shortcuts TEXT NOT NULL DEFAULT '[]';`,
	`ALTER TABLE tasks ADD COLUMN stage TEXT NOT NULL DEFAULT '';`,
	`CREATE TABLE tasks_new (
		id INTEGER PRIMARY KEY,
		slug TEXT NOT NULL UNIQUE,
		parent_id INTEGER REFERENCES tasks(id),
		root_id INTEGER REFERENCES tasks(id),
		project_id INTEGER REFERENCES projects(id),
		title TEXT NOT NULL,
		branch TEXT NOT NULL,
		base_ref TEXT NOT NULL,
		worktree TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'archived')),
		link TEXT,
		pr TEXT,
		created_by TEXT NOT NULL,
		created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
		shortcuts TEXT NOT NULL DEFAULT '[]',
		stage TEXT NOT NULL DEFAULT ''
	);
	INSERT INTO tasks_new (id, slug, parent_id, root_id, project_id, title, branch, base_ref, worktree, status, link, pr, created_by, created_at, shortcuts, stage)
		SELECT id, slug, parent_id, root_id, project_id, title, branch, base_ref, worktree, status, link, pr, created_by, created_at, shortcuts, stage FROM tasks;
	DROP TABLE tasks;
	ALTER TABLE tasks_new RENAME TO tasks;
	CREATE INDEX tasks_project ON tasks (project_id);
	CREATE INDEX tasks_parent ON tasks (parent_id);`,
	`ALTER TABLE projects ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
	UPDATE projects SET position = (SELECT count(*) FROM projects p WHERE p.name < projects.name);
	ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
	UPDATE tasks SET position = id;`,
	`CREATE TABLE task_prs (
		task_id INTEGER NOT NULL REFERENCES tasks(id),
		url TEXT NOT NULL,
		pr TEXT,
		PRIMARY KEY (task_id, url)
	);`,
	`CREATE TABLE artifact_sessions (
		task_id INTEGER NOT NULL REFERENCES tasks(id),
		path TEXT NOT NULL,
		session_id TEXT NOT NULL REFERENCES sessions(id),
		PRIMARY KEY (task_id, path, session_id)
	);
	INSERT OR IGNORE INTO artifact_sessions (task_id, path, session_id)
		SELECT root, substr(file, instr(file, dir) + length(dir)), session_id FROM (
			SELECT r.id AS root, '/tasks/' || r.slug || '/' AS dir, e.session_id, json_extract(e.data, '$.input.file_path') AS file
			FROM session_events e
			JOIN sessions s ON s.id = e.session_id
			JOIN tasks t ON t.id = s.task_id
			JOIN tasks r ON r.id = coalesce(t.root_id, t.id)
			WHERE e.type = 'tool_use' AND e.at >= s.created_at AND json_extract(e.data, '$.name') IN ('Write', 'Edit'))
		WHERE instr(file, dir) > 0;`,
	`ALTER TABLE comments ADD COLUMN side_end TEXT NOT NULL DEFAULT '';
	ALTER TABLE comments ADD COLUMN col INTEGER NOT NULL DEFAULT 0;
	ALTER TABLE comments ADD COLUMN col_end INTEGER NOT NULL DEFAULT 0;`,
}

// Open opens the database at path and applies pending migrations.
// A database left by an older layer8, with tables but no schema version, is moved to path.legacy first.
func Open(path string) (*sql.DB, error) {
	if err := setAsideLegacy(path); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func setAsideLegacy(path string) error {
	if _, err := os.Stat(path); err != nil {
		return nil
	}
	db, err := sql.Open("sqlite", "file:"+path)
	if err != nil {
		return err
	}
	var version, tables int
	err = db.QueryRow(`SELECT (SELECT user_version FROM pragma_user_version), (SELECT count(*) FROM sqlite_master WHERE type = 'table')`).Scan(&version, &tables)
	db.Close()
	if err != nil || version > 0 || tables == 0 {
		return err
	}
	for _, suffix := range []string{"", "-wal", "-shm"} {
		if err := os.Rename(path+suffix, path+".legacy"+suffix); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	slog.Warn("moved a database from an older layer8 aside", "path", path+".legacy")
	return nil
}

func migrate(db *sql.DB) error {
	var version int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	if _, err := db.Exec(`PRAGMA foreign_keys = OFF`); err != nil {
		return err
	}
	defer db.Exec(`PRAGMA foreign_keys = ON`)
	for i := version; i < len(migrations); i++ {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		if _, err := tx.Exec(migrations[i]); err != nil {
			tx.Rollback()
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err := tx.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, i+1)); err != nil {
			tx.Rollback()
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}
	return nil
}
