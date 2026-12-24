package github

import (
	"context"
	"encoding/json"
	"log/slog"
	"path"
	"regexp"
	"strconv"
)

const openedQuery = `SELECT s.task_id, r.data FROM session_events r
	JOIN sessions s ON s.id = r.session_id JOIN tasks t ON t.id = s.task_id
	WHERE r.id > ? AND r.id <= ? AND +r.type = 'tool_result' AND t.status != 'archived'
	AND r.data LIKE '%github.com/%/pull/%'
	AND EXISTS (SELECT 1 FROM session_events u WHERE u.session_id = r.session_id AND u.id < r.id
		AND u.type = 'tool_use' AND u.data LIKE '%gh pr create%' AND u.data ->> '$.id' = r.data ->> '$.toolUseId')`

var openedURL = regexp.MustCompile(`(?m)(https://github\.com/[\w.-]+/[\w.-]+/pull/\d+)\s*$`)

// openedURLs returns the pull request URLs that end a line of a tool result's text.
func openedURLs(result string) []string {
	var r struct{ Content json.RawMessage }
	json.Unmarshal([]byte(result), &r)
	var text string
	var blocks []struct{ Text string }
	if json.Unmarshal(r.Content, &text) != nil {
		json.Unmarshal(r.Content, &blocks)
	}
	for _, b := range blocks {
		text += b.Text + "\n"
	}
	var urls []string
	for _, m := range openedURL.FindAllStringSubmatch(text, -1) {
		urls = append(urls, m[1])
	}
	return urls
}

// scan links the pull requests that sessions opened with gh pr create since the last scan.
func (s *Service) scan(ctx context.Context) error {
	s.scanning.Lock()
	defer s.scanning.Unlock()
	var last int64
	if err := s.db.QueryRowContext(ctx, `SELECT coalesce(max(id), 0) FROM session_events`).Scan(&last); err != nil {
		return err
	}
	type link struct {
		task int64
		url  string
	}
	var links []link
	rows, err := s.db.QueryContext(ctx, openedQuery, s.scanned, last)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var task int64
		var result string
		if err := rows.Scan(&task, &result); err != nil {
			return err
		}
		for _, url := range openedURLs(result) {
			links = append(links, link{task, url})
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, l := range links {
		if _, err := s.db.ExecContext(ctx, `INSERT OR IGNORE INTO task_prs (task_id, url) VALUES (?, ?)`, l.task, l.url); err != nil {
			return err
		}
	}
	s.scanned = last
	return nil
}

const linkedQuery = `SELECT t.id, t.slug, l.url, coalesce(l.pr, '') FROM task_prs l JOIN tasks t ON t.id = l.task_id
	WHERE (?1 = '' OR t.slug = ?1)
	AND ((l.pr IS NULL AND t.status != 'archived') OR l.pr ->> '$.state' = 'open')
	AND NOT EXISTS (SELECT 1 FROM tasks o WHERE o.pr ->> '$.url' = l.url AND (o.slug = t.slug OR o.slug LIKE t.slug || '--%'))`

// refreshLinked reads the linked pull requests that are open or not read yet, of one task or of all when slug is empty.
func (s *Service) refreshLinked(ctx context.Context, slug string) error {
	type link struct {
		task            int64
		slug, url, data string
	}
	var links []link
	rows, err := s.db.QueryContext(ctx, linkedQuery, slug)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var l link
		if err := rows.Scan(&l.task, &l.slug, &l.url, &l.data); err != nil {
			return err
		}
		links = append(links, l)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, l := range links {
		var prev PR
		json.Unmarshal([]byte(l.data), &prev)
		number, _ := strconv.Atoi(path.Base(l.url))
		pr, err := s.read(ctx, RepoOfURL(l.url), number, prev.Checks)
		if err != nil {
			slog.Warn("linked pull request refresh failed", "task", addrOf(l.slug), "url", l.url, "err", err)
			continue
		}
		data, _ := json.Marshal(pr)
		if string(data) == l.data {
			continue
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE task_prs SET pr = ? WHERE task_id = ? AND url = ?`, string(data), l.task, l.url); err != nil {
			return err
		}
		s.tree.Changed(lineage(addrOf(l.slug))...)
	}
	return nil
}
