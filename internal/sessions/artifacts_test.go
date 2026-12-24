package sessions_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/harness"
	"github.com/crashPopeye/layer8/internal/sessions"
	"github.com/crashPopeye/layer8/internal/tasks"
)

func TestArtifactsAreCreditedToTheSessionThatWroteThem(t *testing.T) {
	claude := func(input string) any { return json.RawMessage(input) }
	for _, tc := range []struct {
		name, tool string
		input      any
		writes     []string
		failed     bool
		want       []string
	}{
		{name: "write", tool: "Write", input: claude(`{"file_path":"DIR/new.md"}`), writes: []string{"new.md"}, want: []string{"new.md"}},
		{name: "edit in a subfolder", tool: "Edit", input: claude(`{"file_path":"DIR/notes/a.md"}`), writes: []string{"notes/a.md"}, want: []string{"notes/a.md"}},
		{name: "failed write", tool: "Write", input: claude(`{"file_path":"DIR/new.md"}`), writes: []string{"new.md"}, failed: true},
		{name: "write outside the folder", tool: "Write", input: claude(`{"file_path":"/wt/new.md"}`), writes: []string{"new.md"}},
		{name: "read", tool: "Read", input: claude(`{"file_path":"DIR/new.md"}`), writes: []string{"new.md"}},
		{name: "codex changes", tool: "Write", input: map[string]any{"file_path": "DIR/a.md", "changes": []map[string]any{{"path": "DIR/a.md"}, {"path": "DIR/b.md"}}},
			writes: []string{"a.md", "b.md"}, want: []string{"a.md", "b.md"}},
		{name: "shell naming the file", tool: "Bash", input: claude(`{"command":"cd x && echo hi > new.md"}`), writes: []string{"new.md", "other.md"}, want: []string{"new.md"}},
		{name: "shell naming the folder", tool: "Bash", input: claude(`{"command":"gen --out DIR"}`), writes: []string{"new.md"}, want: []string{"new.md"}},
		{name: "failed shell naming the variable", tool: "Bash", input: map[string]any{"command": "gen $LAYER8_ARTIFACTS; false"}, writes: []string{"new.md"}, failed: true, want: []string{"new.md"}},
		{name: "shell naming nothing", tool: "Bash", input: claude(`{"command":"make"}`), writes: []string{"new.md"}},
		{name: "shell reading an old file", tool: "Bash", input: claude(`{"command":"cat DIR/old.md"}`)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := newEnv(t, sessions.Options{})
			s, p := e.start(`{"prompt":"go"}`)
			dir := e.get(e.task).Fields["artifacts"].(string)
			write := func(file string) string {
				full := filepath.Join(dir, file)
				os.MkdirAll(filepath.Dir(full), 0o755)
				if err := os.WriteFile(full, []byte("x"), 0o644); err != nil {
					t.Fatal(err)
				}
				return full
			}
			hourAgo := time.Now().Add(-time.Hour)
			os.Chtimes(write("old.md"), hourAgo, hourAgo)

			raw, _ := json.Marshal(tc.input)
			raw = []byte(strings.ReplaceAll(string(raw), "DIR", dir))
			var input any = json.RawMessage(raw)
			if _, codex := tc.input.(map[string]any); codex {
				var m map[string]any
				json.Unmarshal(raw, &m)
				input = m
			}
			p.sink.OnEvent(harness.Event{Type: harness.EventToolUse, Data: map[string]any{"id": "t1", "name": tc.tool, "input": input}})
			for _, f := range tc.writes {
				write(f)
			}
			p.sink.OnEvent(harness.Event{Type: harness.EventToolResult, Data: map[string]any{"toolUseId": "t1", "isError": tc.failed}})

			var got []string
			for _, f := range e.get(e.task).Fields["artifactFiles"].([]tasks.Artifact) {
				if slices.Contains(f.Sessions, s) {
					got = append(got, f.Title)
				}
			}
			if !slices.Equal(got, tc.want) {
				t.Errorf("credited %v, want %v", got, tc.want)
			}
		})
	}
}
