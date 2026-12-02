package server_test

import (
	"slices"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/server"
	"github.com/crashPopeye/layer8/internal/tree"
)

func TestCoalescerMergesABurstIntoOneSortedEvent(t *testing.T) {
	h := server.NewHub()
	events, cancel := h.Subscribe()
	defer cancel()
	c := server.NewCoalescer(h, 100*time.Millisecond)

	c.Add([]tree.Addr{"task:b", "session:1"})
	time.Sleep(10 * time.Millisecond)
	c.Add([]tree.Addr{"task:a"})
	time.Sleep(10 * time.Millisecond)
	c.Add([]tree.Addr{"task:b"})

	got := nodeAddrs(t, events)
	if want := []tree.Addr{"session:1", "task:a", "task:b"}; !slices.Equal(got, want) {
		t.Fatalf("addrs = %v, want %v", got, want)
	}
	select {
	case e := <-events:
		t.Fatalf("unexpected second event %+v", e)
	case <-time.After(150 * time.Millisecond):
	}
}

func TestCoalescerSeparatesCallsFurtherApartThanTheWindow(t *testing.T) {
	h := server.NewHub()
	events, cancel := h.Subscribe()
	defer cancel()
	c := server.NewCoalescer(h, 100*time.Millisecond)

	c.Add([]tree.Addr{"task:a"})
	time.Sleep(150 * time.Millisecond)
	c.Add([]tree.Addr{"task:b"})

	if got := nodeAddrs(t, events); !slices.Equal(got, []tree.Addr{"task:a"}) {
		t.Fatalf("first addrs = %v", got)
	}
	if got := nodeAddrs(t, events); !slices.Equal(got, []tree.Addr{"task:b"}) {
		t.Fatalf("second addrs = %v", got)
	}
}

func nodeAddrs(t *testing.T, events <-chan server.Event) []tree.Addr {
	t.Helper()
	select {
	case e := <-events:
		if e.Name != "node" {
			t.Fatalf("event name = %q", e.Name)
		}
		return e.Data.(server.NodeChange).Addrs
	case <-time.After(time.Second):
		t.Fatal("no node event")
	}
	return nil
}
