package claude

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeClaude(t *testing.T, body string) (Harness, string) {
	t.Helper()
	dir := t.TempDir()
	bin := filepath.Join(dir, "claude")
	script := "#!/bin/sh\necho \"$@\" > " + dir + "/argv\ncat > " + dir + "/stdin\n" + body + "\n"
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return Harness{Bin: bin, Env: []string{"PATH=/usr/bin:/bin"}}, dir
}

func TestName(t *testing.T) {
	h, dir := fakeClaude(t, "echo '  Fix: \"Handle 0-byte uploads\".  '")
	kind, title, err := h.Name(t.Context(), "the upload endpoint crashes on 0-byte files")
	if err != nil {
		t.Fatal(err)
	}
	if kind != "fix" || title != "Handle 0-byte uploads" {
		t.Fatalf("kind = %q, title = %q", kind, title)
	}
	argv, _ := os.ReadFile(filepath.Join(dir, "argv"))
	if a := string(argv); !strings.Contains(a, "-p") || !strings.Contains(a, "--model haiku") || strings.Contains(a, "upload") {
		t.Fatalf("argv = %q", a)
	}
	stdin, _ := os.ReadFile(filepath.Join(dir, "stdin"))
	if !strings.Contains(string(stdin), "<message>\nthe upload endpoint crashes on 0-byte files\n</message>") {
		t.Fatalf("stdin = %q", stdin)
	}
}

func TestNameRejectsOtherReplies(t *testing.T) {
	for _, reply := range []string{"", "Sure, I can help with that", "idea: Artifact publishing", "fix:"} {
		h, _ := fakeClaude(t, "echo '"+reply+"'")
		if kind, title, err := h.Name(t.Context(), "anything"); err == nil {
			t.Fatalf("reply %q gave %q, %q", reply, kind, title)
		}
	}
}

func TestNameFilesQuestionsUnderChore(t *testing.T) {
	h, _ := fakeClaude(t, "echo 'question: Artifact publishing'")
	if kind, title, err := h.Name(t.Context(), "anything"); kind != "chore" || title != "Artifact publishing" || err != nil {
		t.Fatalf("kind = %q, title = %q, err = %v", kind, title, err)
	}
}

func TestNameKeepsQuotesInsideTitle(t *testing.T) {
	h, _ := fakeClaude(t, `echo 'fix: Artifact panel shows "load failed"'`)
	if _, title, err := h.Name(t.Context(), "anything"); title != `Artifact panel shows "load failed"` || err != nil {
		t.Fatalf("title = %q, err = %v", title, err)
	}
}

func TestNameFails(t *testing.T) {
	h, _ := fakeClaude(t, "echo boom >&2; exit 1")
	if _, _, err := h.Name(t.Context(), "anything"); err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("err = %v", err)
	}
}
