package gitx

import (
	"context"
	"sync"
	"time"

	"github.com/crashPopeye/layer8/internal/tree"
)

const (
	memoTTL           = 2 * time.Second
	readTimeout       = time.Minute
	backgroundReaders = 4
)

type memoKey struct{ dir, key string }

type result struct {
	val any
	err error
}

type memoCall struct {
	done chan struct{}
	result
}

// memoEntry holds the last result of a key, the call computing the next one, and whom to tell when it differs.
type memoEntry struct {
	last    result
	known   bool
	at      time.Time
	call    *memoCall
	queued  bool
	changed func()
}

func (e *memoEntry) fresh() bool { return time.Since(e.at) < memoTTL }

var (
	memoMu     sync.Mutex
	memoMap    = map[memoKey]*memoEntry{}
	background = make(chan struct{}, backgroundReaders)
)

func entryOf(k memoKey) *memoEntry {
	e, ok := memoMap[k]
	if !ok {
		e = &memoEntry{}
		memoMap[k] = e
	}
	return e
}

// Memo returns fn's result for (dir, key), sharing one call among concurrent callers and reusing it, errors included, for memoTTL.
func Memo[T comparable](dir, key string, fn func() (T, error)) (T, error) {
	memoMu.Lock()
	e := entryOf(memoKey{dir, key})
	if e.fresh() {
		defer memoMu.Unlock()
		v, _ := e.last.val.(T)
		return v, e.last.err
	}
	c := e.call
	if c != nil {
		memoMu.Unlock()
		<-c.done
	} else {
		c = &memoCall{done: make(chan struct{})}
		e.call = c
		memoMu.Unlock()
		func() {
			defer e.finish(c)
			c.val, c.err = fn()
		}()
	}
	v, _ := c.val.(T)
	return v, c.err
}

// finish keeps c's result, unless Forget outdated it, and reports it when it differs from the last one.
func (e *memoEntry) finish(c *memoCall) {
	defer close(c.done)
	memoMu.Lock()
	defer memoMu.Unlock()
	if e.call != c {
		return
	}
	differs := !e.known || e.last.val != c.val || (e.last.err == nil) != (c.err == nil)
	if differs && e.changed != nil {
		go e.changed()
	}
	e.last, e.known, e.at, e.call, e.changed = c.result, true, time.Now(), nil, nil
}

// LastKnown returns the last successful result for (dir, key) without waiting. When that is outdated it runs fn
// in the background, a few at a time across all keys, and calls changed if the result differs.
func LastKnown[T comparable](dir, key string, changed func(), fn func() (T, error)) (T, bool) {
	memoMu.Lock()
	defer memoMu.Unlock()
	e := entryOf(memoKey{dir, key})
	if !e.fresh() {
		e.changed = changed
		if e.call == nil && !e.queued {
			e.queued = true
			go func() {
				background <- struct{}{}
				defer func() { <-background }()
				memoMu.Lock()
				e.queued = false
				memoMu.Unlock()
				Memo(dir, key, fn)
			}()
		}
	}
	v, _ := e.last.val.(T)
	return v, e.known && e.last.err == nil
}

// Forget outdates every memoized result for dir.
func Forget(dir string) {
	memoMu.Lock()
	defer memoMu.Unlock()
	for k, e := range memoMap {
		if k.dir == dir {
			e.at, e.call = time.Time{}, nil
		}
	}
}

// Field computes a field of the node at addr from the worktree at dir, read the way ctx asks for; ok is false when there is no value.
func Field[T comparable](ctx context.Context, t *tree.Tree, addr tree.Addr, dir, key string, fn func(context.Context) (T, error)) (v T, ok bool) {
	read := func() (T, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), readTimeout)
		defer cancel()
		return fn(ctx)
	}
	switch tree.ReadOf(ctx) {
	case tree.Stored:
		return v, false
	case tree.LastKnown:
		return LastKnown(dir, key, func() { t.Changed(addr) }, read)
	case tree.Fresh:
		return value(read())
	}
	return value(Memo(dir, key, read))
}

func value[T any](v T, err error) (T, bool) { return v, err == nil }
