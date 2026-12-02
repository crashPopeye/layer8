package gitx

import (
	"sync"
	"time"
)

const memoTTL = 2 * time.Second

type memoKey struct{ dir, key string }

type memoEntry struct {
	done chan struct{}
	at   time.Time
	val  any
	err  error
}

func (e *memoEntry) fresh() bool {
	select {
	case <-e.done:
		return time.Since(e.at) < memoTTL
	default:
		return true
	}
}

var (
	memoMu  sync.Mutex
	memoMap = map[memoKey]*memoEntry{}
)

// Memo returns fn's result for (dir, key), sharing one call among concurrent callers and reusing it, errors included, for memoTTL.
func Memo[T any](dir, key string, fn func() (T, error)) (T, error) {
	k := memoKey{dir, key}
	memoMu.Lock()
	e, ok := memoMap[k]
	if !ok || !e.fresh() {
		e = &memoEntry{done: make(chan struct{})}
		memoMap[k] = e
		memoMu.Unlock()
		func() {
			defer close(e.done)
			defer func() { e.at = time.Now() }()
			e.val, e.err = fn()
		}()
	} else {
		memoMu.Unlock()
		<-e.done
	}
	v, _ := e.val.(T)
	return v, e.err
}

// Forget drops every memoized result for dir.
func Forget(dir string) {
	memoMu.Lock()
	defer memoMu.Unlock()
	for k := range memoMap {
		if k.dir == dir {
			delete(memoMap, k)
		}
	}
}
