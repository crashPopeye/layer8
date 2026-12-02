package gitx_test

import (
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/gitx"
)

func TestMemoSharesConcurrentCalls(t *testing.T) {
	dir := t.TempDir()
	var calls atomic.Int32
	release := make(chan struct{})
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			v, _ := gitx.Memo(dir, "k", func() (int, error) {
				calls.Add(1)
				<-release
				return 7, nil
			})
			if v != 7 {
				t.Errorf("v = %d", v)
			}
		})
	}
	time.Sleep(20 * time.Millisecond)
	close(release)
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("fn ran %d times", n)
	}
}

func TestMemoCachesUntilForget(t *testing.T) {
	dir := t.TempDir()
	calls := 0
	fn := func() (int, error) { calls++; return calls, nil }
	gitx.Memo(dir, "k", fn)
	if v, _ := gitx.Memo(dir, "k", fn); v != 1 {
		t.Fatalf("second call = %d, want cached 1", v)
	}
	gitx.Forget(dir)
	if v, _ := gitx.Memo(dir, "k", fn); v != 2 {
		t.Fatalf("after Forget = %d, want 2", v)
	}
}

func TestMemoCachesErrors(t *testing.T) {
	dir := t.TempDir()
	boom := errors.New("boom")
	calls := 0
	fn := func() (string, error) { calls++; return "", boom }
	gitx.Memo(dir, "k", fn)
	if _, err := gitx.Memo(dir, "k", fn); !errors.Is(err, boom) || calls != 1 {
		t.Fatalf("err = %v, calls = %d", err, calls)
	}
}
