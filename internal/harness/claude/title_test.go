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

func TestTitle(t *testing.T) {
	h, dir := fakeClaude(t, "echo '  Reproduce 0-byte upload crash  '")
	got, err := h.Title(t.Context(), "the upload endpoint crashes on 0-byte files")
	if err != nil {
		t.Fatal(err)
	}
	if got != "Reproduce 0-byte upload crash" {
		t.Fatalf("title = %q", got)
	}
	argv, _ := os.ReadFile(filepath.Join(dir, "argv"))
	if a := string(argv); !strings.Contains(a, "-p") || !strings.Contains(a, "--model haiku") || strings.Contains(a, "upload") {
		t.Fatalf("argv = %q", a)
	}
	stdin, _ := os.ReadFile(filepath.Join(dir, "stdin"))
	if !strings.HasSuffix(string(stdin), "the upload endpoint crashes on 0-byte files") {
		t.Fatalf("stdin = %q", stdin)
	}
}

func TestTitleFails(t *testing.T) {
	h, _ := fakeClaude(t, "echo boom >&2; exit 1")
	if _, err := h.Title(t.Context(), "anything"); err == nil || !strings.Contains(err.Error(), "boom") {
		t.Fatalf("err = %v", err)
	}
}
