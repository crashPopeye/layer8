package sessions

import (
	"context"
	"encoding/json"
	"log/slog"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/crashPopeye/layer8/internal/harness"
)

// clockSlack covers a tool that starts before its tool_use event arrives.
const clockSlack = 500 * time.Millisecond

// call is a running tool call that may write artifacts: paths for a file tool, command for a shell.
type call struct {
	at      time.Time
	paths   []string
	command string
}

// began keeps a tool call that may write artifacts until it ends.
func (s *sink) began(e harness.Event) {
	id, _ := e.Data["id"].(string)
	raw, _ := json.Marshal(e.Data["input"])
	var in struct {
		FilePath string `json:"file_path"`
		Changes  []struct {
			Path string `json:"path"`
		} `json:"changes"`
		Command string `json:"command"`
	}
	json.Unmarshal(raw, &in)
	c := call{at: time.Now()}
	switch e.Data["name"] {
	case "Write", "Edit":
		files := []string{in.FilePath}
		for _, ch := range in.Changes {
			files = append(files, ch.Path)
		}
		for _, f := range files {
			if rel, err := filepath.Rel(s.artifacts, f); err == nil && filepath.IsLocal(rel) && !slices.Contains(c.paths, rel) {
				c.paths = append(c.paths, rel)
			}
		}
	case "Bash":
		c.command = in.Command
	}
	if len(c.paths) > 0 || c.command != "" {
		s.calls[id] = c
	}
}

// ended credits the session with the artifacts its finished tool call wrote.
func (s *sink) ended(e harness.Event) {
	id, _ := e.Data["toolUseId"].(string)
	c, ok := s.calls[id]
	if !ok {
		return
	}
	delete(s.calls, id)
	paths := c.paths
	if c.command != "" {
		paths = s.writtenBy(c)
	} else if e.Data["isError"] == true {
		return
	}
	if len(paths) == 0 {
		return
	}
	if err := s.m.tasks.Wrote(context.Background(), s.root, s.r.id8, paths...); err != nil {
		slog.Warn("artifact authorship not recorded", "session", s.r.id8, "err", err)
	}
}

// writtenBy returns the artifacts modified since a shell command started that the command
// names, by file name or through the artifacts folder.
func (s *sink) writtenBy(c call) []string {
	files, err := s.m.tasks.ModifiedSince(s.root, c.at.Add(-clockSlack))
	if err != nil {
		slog.Warn("artifacts not read", "session", s.r.id8, "err", err)
	}
	if strings.Contains(c.command, s.artifacts) || strings.Contains(c.command, "LAYER8_ARTIFACTS") {
		return files
	}
	return slices.DeleteFunc(files, func(f string) bool { return !strings.Contains(c.command, path.Base(f)) })
}
