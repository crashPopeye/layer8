package tasks_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/crashPopeye/layer8/internal/gitx"
	"github.com/crashPopeye/layer8/internal/tree"
)

func TestCreateWhileWindowReads(t *testing.T) {
	e := newEnv(t)
	for i := range 300 {
		os.WriteFile(filepath.Join(e.repo, fmt.Sprintf("f%d.txt", i)), []byte("x\n"), 0o644)
	}
	git(t, e.repo, "add", "--all")
	git(t, e.repo, "commit", "-q", "-m", "files")

	ctx, stop := context.WithCancel(tree.WithRead(t.Context(), tree.LastKnown))
	var readers sync.WaitGroup
	defer readers.Wait()
	defer stop()
	for i := range 5 {
		slug := fmt.Sprintf("eng-%d", i)
		worktree := filepath.Join(e.home, "worktrees", "api-gateway", slug)
		created := make(chan struct{})
		for range 4 {
			readers.Go(func() {
				for ctx.Err() == nil {
					select {
					case <-created:
						return
					default:
						e.tree.Get(ctx, tree.Actor{Kind: "user"}, tree.Addr("task:"+slug), 0)
						gitx.Forget(worktree)
					}
				}
			})
		}
		r := e.do("project:api-gateway", "create-task", `{"title":"T","slug":"`+slug+`"}`)
		close(created)
		if !r.OK {
			t.Fatalf("create %s: %s", slug, r.Message)
		}
	}
}

func TestFailedCreateCanBeRetried(t *testing.T) {
	e := newEnv(t)
	worktree := filepath.Join(e.home, "worktrees", "api-gateway", "eng-482")
	hook := filepath.Join(e.repo, ".git", "hooks", "post-checkout")
	os.MkdirAll(filepath.Dir(hook), 0o755)
	os.WriteFile(hook, []byte("#!/bin/sh\nexit 1\n"), 0o755)
	create := func() tree.Result {
		return e.do("project:api-gateway", "create-task", `{"title":"T","slug":"eng-482"}`)
	}

	if r := create(); r.OK {
		t.Fatal("create must fail with a failing hook")
	}
	if _, err := os.Stat(worktree); !os.IsNotExist(err) {
		t.Fatal("folder left behind")
	}
	if gitx.RefExists(t.Context(), e.repo, "refs/heads/eng-482") {
		t.Fatal("branch left behind")
	}
	if p := e.get("project:api-gateway"); len(p.Children) != 0 {
		t.Fatalf("task left behind: %+v", p.Children)
	}

	os.Remove(hook)
	if r := create(); !r.OK {
		t.Fatalf("retry: %s", r.Message)
	}
}

func TestFailedCreateKeepsWhatItDidNotMake(t *testing.T) {
	e := newEnv(t)
	taken := filepath.Join(e.home, "worktrees", "api-gateway", "taken")
	git(t, e.repo, "worktree", "add", "-b", "other", taken)
	git(t, e.repo, "branch", "mine")

	for _, args := range []string{`{"title":"T","slug":"taken"}`, `{"title":"T","slug":"free","branch":"mine"}`} {
		if r := e.do("project:api-gateway", "create-task", args); r.OK {
			t.Fatalf("create %s must fail", args)
		}
	}
	if _, err := os.Stat(filepath.Join(taken, ".git")); err != nil {
		t.Fatal("removed a worktree it did not make")
	}
	if !gitx.RefExists(t.Context(), e.repo, "refs/heads/mine") {
		t.Fatal("deleted a branch it did not make")
	}
	if gitx.RefExists(t.Context(), e.repo, "refs/heads/taken") {
		t.Fatal("branch left behind")
	}
}
