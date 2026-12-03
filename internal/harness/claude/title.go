package claude

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"

	"github.com/crashPopeye/layer8/internal/harness"
)

const titleInstruction = "Write a title of at most 6 words for the task below. Reply with the title only, no quotes or punctuation at the end.\n\n"

// Title asks a small model for a short title summarising prompt.
func (h Harness) Title(ctx context.Context, prompt string) (string, error) {
	env := h.Env
	if env == nil {
		env = harness.ShellEnv()
	}
	bin, err := harness.LookPath(cmp.Or(h.Bin, "claude"), env)
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, bin, "-p", "--model", "haiku", "--no-session-persistence")
	cmd.Dir = os.TempDir()
	cmd.Env = env
	cmd.Stdin = strings.NewReader(titleInstruction + prompt)
	var stderr harness.Tail
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("claude -p: %w: %s", err, strings.TrimSpace(stderr.String()))
	}
	return strings.TrimSpace(string(out)), nil
}
