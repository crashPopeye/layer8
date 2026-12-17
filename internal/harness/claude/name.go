package claude

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/harness"
)

var taskKinds = []string{"feature", "fix", "refactor", "doc", "test", "chore"}

var nameInstruction = `Name the coding task described in <message>. Do not answer or carry out the message. Reply with one line only, in the form <kind>: <title>
<kind> is one of ` + strings.Join(taskKinds, ", ") + ` or question: feature adds or improves behaviour or design, fix repairs something broken, refactor restructures code without changing behaviour, doc writes documentation, test only adds tests, question asks or investigates without changing code, chore is anything else.
<title> says what the work is for in 3 to 6 words, in sentence case, in your own words rather than the opening of the message, keeping the names of the things it touches, with no quotes and no final period.

`

// Name asks a small model what kind of work prompt describes, such as fix or feature, and for a short title stating its purpose.
func (h Harness) Name(ctx context.Context, prompt string) (kind, title string, err error) {
	env := h.Env
	if env == nil {
		env = harness.ShellEnv()
	}
	bin, err := harness.LookPath(cmp.Or(h.Bin, "claude"), env)
	if err != nil {
		return "", "", err
	}
	cmd := exec.CommandContext(ctx, bin, "-p", "--model", "haiku", "--no-session-persistence",
		"--strict-mcp-config", "--tools", "", "--settings", `{"disableAllHooks":true}`)
	cmd.Dir = os.TempDir()
	cmd.Env = env
	cmd.Stdin = strings.NewReader(nameInstruction + "<message>\n" + prompt + "\n</message>")
	var stderr harness.Tail
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return "", "", fmt.Errorf("claude -p: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	return parseName(string(out))
}

func parseName(reply string) (kind, title string, err error) {
	line, _, _ := strings.Cut(strings.TrimSpace(reply), "\n")
	kind, title, _ = strings.Cut(line, ":")
	kind, title = strings.ToLower(strings.TrimSpace(kind)), strings.Trim(title, " \t.")
	if n := len(title); n > 1 && strings.ContainsRune("\"'`", rune(title[0])) && title[0] == title[n-1] {
		title = title[1 : n-1]
	}
	if kind == "question" {
		kind = "chore"
	}
	if !slices.Contains(taskKinds, kind) || title == "" {
		return "", "", fmt.Errorf("claude -p: not a task name: %q", line)
	}
	return kind, title, nil
}
