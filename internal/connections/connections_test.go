package connections

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/crashPopeye/layer8/internal/store"
	"github.com/crashPopeye/layer8/internal/tree"
)

type mapVault struct {
	mu      sync.Mutex
	items   map[string][]byte
	saveErr error
}

func (v *mapVault) Load(name string) ([]byte, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	b, ok := v.items[name]
	if !ok {
		return nil, ErrNoSecret
	}
	return b, nil
}

func (v *mapVault) Save(name string, secret []byte) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.saveErr != nil {
		return v.saveErr
	}
	v.items[name] = secret
	return nil
}

func (v *mapVault) Delete(name string) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if _, ok := v.items[name]; !ok {
		return ErrNoSecret
	}
	delete(v.items, name)
	return nil
}

type fakeLinear struct {
	*httptest.Server
	mu         sync.Mutex
	forms      []url.Values
	revokeCode int
}

func newFakeLinear(t *testing.T) *fakeLinear {
	f := &fakeLinear{revokeCode: http.StatusOK}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /oauth/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		f.mu.Lock()
		f.forms = append(f.forms, r.PostForm)
		f.mu.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"access_token": "lin_oauth_7c9", "refresh_token": "lin_refresh_2d4", "expires_in": 86399, "scope": "read,write"})
	})
	mux.HandleFunc("POST /oauth/revoke", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(f.revokeCode) })
	mux.HandleFunc("POST /graphql", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer lin_oauth_7c9" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Write([]byte(`{"data":{"viewer":{"email":"alex@scoreplay.io"}}}`))
	})
	mux.HandleFunc("GET /user", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{"login":"octocat"}`)) })
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

type env struct {
	t      *testing.T
	tree   *tree.Tree
	svc    *Service
	vault  *mapVault
	linear *fakeLinear
	opened []string
	now    time.Time
	ghErr  error
}

func newEnv(t *testing.T, stored map[string][]byte) *env {
	t.Helper()
	db, err := store.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if stored == nil {
		stored = map[string][]byte{}
	}
	e := &env{t: t, tree: tree.New(db), vault: &mapVault{items: stored}, linear: newFakeLinear(t), now: time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)}
	api := e.linear.URL
	e.svc = Register(e.tree, Options{
		Providers: []Provider{
			{Name: "linear", Title: "Linear", API: api, Account: linearAccount, OAuth: &OAuth{
				ClientID: "3f1c", AuthorizeURL: "https://linear.app/oauth/authorize", TokenURL: api + "/oauth/token", RevokeURL: api + "/oauth/revoke", Scopes: "read,write"}},
			{Name: "github", Title: "GitHub", API: api, Account: githubAccount, Token: func(context.Context) (string, error) { return "gho_abc", e.ghErr }},
		},
		Callback: "http://127.0.0.1:7979/oauth/callback",
		HTTP:     http.DefaultClient,
		Vault:    e.vault,
		Open:     func(_ context.Context, u string) error { e.opened = append(e.opened, u); return nil },
		Now:      func() time.Time { return e.now },
	})
	return e
}

func (e *env) do(addr tree.Addr, action string, by tree.Actor) tree.Result {
	e.t.Helper()
	return e.tree.Do(e.t.Context(), by, []tree.Op{{Target: addr, Action: action}})[0]
}

func (e *env) get(addr tree.Addr) tree.Node {
	e.t.Helper()
	n, err := e.tree.Get(e.t.Context(), tree.Actor{Kind: "user"}, addr, 1)
	if err != nil {
		e.t.Fatal(err)
	}
	return n
}

func actions(n tree.Node) []string {
	var names []string
	for _, a := range n.Actions {
		names = append(names, a.Name)
	}
	return names
}

var user = tree.Actor{Kind: "user"}

func storedGrant() map[string][]byte {
	raw, _ := json.Marshal(grant{Access: "lin_oauth_7c9", Refresh: "lin_refresh_2d4", Account: "alex@scoreplay.io", Scopes: "read,write"})
	return map[string][]byte{"linear": raw}
}

func TestStartStateComesFromVault(t *testing.T) {
	n := newEnv(t, nil).get("connection:linear")
	if n.Fields["state"] != disconnected || !slices.Equal(actions(n), []string{"connect"}) {
		t.Fatalf("empty vault: state %v actions %v", n.Fields["state"], actions(n))
	}
	n = newEnv(t, storedGrant()).get("connection:linear")
	if n.Fields["state"] != connected || n.Fields["account"] != "alex@scoreplay.io" || !slices.Equal(actions(n), []string{"disconnect"}) {
		t.Fatalf("stored grant: fields %v actions %v", n.Fields, actions(n))
	}
	if got := n.Fields["usedBy"].([]string); len(got) != 0 {
		t.Fatalf("usedBy %v, want empty", got)
	}
}

func TestConnectionsChildrenCarryState(t *testing.T) {
	n := newEnv(t, storedGrant()).get("connections")
	want := []tree.Summary{
		{Addr: "connection:linear", Kind: "connection", Title: "Linear", Status: connected},
		{Addr: "connection:github", Kind: "connection", Title: "GitHub", Status: connected},
	}
	if !reflect.DeepEqual(n.Children, want) {
		t.Fatalf("children %+v", n.Children)
	}
}

func TestActionsPerState(t *testing.T) {
	e := newEnv(t, nil)
	if r := e.do("connection:linear", "connect", user); !r.OK || r.Message != "finish in your browser" {
		t.Fatalf("connect: %+v", r)
	}
	n := e.get("connection:linear")
	if n.Fields["state"] != connecting || !slices.Equal(actions(n), []string{"cancel"}) {
		t.Fatalf("connecting: state %v actions %v", n.Fields["state"], actions(n))
	}
	if r := e.do("connection:linear", "cancel", user); !r.OK {
		t.Fatalf("cancel: %+v", r)
	}
	if n := e.get("connection:linear"); n.Fields["state"] != disconnected {
		t.Fatalf("after cancel: %v", n.Fields["state"])
	}
	if r := e.do("connection:linear", "disconnect", user); r.OK {
		t.Fatalf("disconnect while disconnected: %+v", r)
	}
}

func TestPendingFlowExpires(t *testing.T) {
	e := newEnv(t, nil)
	e.do("connection:linear", "connect", user)
	e.now = e.now.Add(flowTTL)
	if n := e.get("connection:linear"); n.Fields["state"] != disconnected {
		t.Fatalf("after ttl: %v", n.Fields["state"])
	}
}

func TestAgentsCannotChangeConnections(t *testing.T) {
	e := newEnv(t, nil)
	for _, by := range []tree.Actor{{Kind: "session", ID: "9c41e0aa"}, {Kind: "mcp"}} {
		r := e.do("connection:linear", "connect", by)
		if r.OK || r.Message != "agents can read connections but not change them" {
			t.Fatalf("%s: %+v", by, r)
		}
	}
	if r := e.do("connection:linear", "connect", tree.Actor{Kind: "plugin", ID: "linear-issues"}); !r.OK {
		t.Fatalf("plugin: %+v", r)
	}
}

func TestDisconnectDeletesEvenWhenRevokeFails(t *testing.T) {
	e := newEnv(t, storedGrant())
	e.linear.revokeCode = http.StatusInternalServerError
	r := e.do("connection:linear", "disconnect", user)
	if !r.OK || r.Message != "disconnected; Linear did not confirm revocation" {
		t.Fatalf("disconnect: %+v", r)
	}
	if _, err := e.vault.Load("linear"); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("vault still holds linear: %v", err)
	}
	if n := e.get("connection:linear"); n.Fields["state"] != disconnected || n.Fields["account"] != "" {
		t.Fatalf("after disconnect: %v", n.Fields)
	}
}

func TestDisconnectConfirmed(t *testing.T) {
	e := newEnv(t, storedGrant())
	if r := e.do("connection:linear", "disconnect", user); !r.OK || r.Message != disconnected {
		t.Fatalf("disconnect: %+v", r)
	}
}

func TestGitHubFollowsGH(t *testing.T) {
	e := newEnv(t, nil)
	n := e.get("connection:github")
	if n.Fields["state"] != connected || n.Fields["account"] != "octocat" || n.Fields["via"] != "gh" || len(n.Actions) != 0 {
		t.Fatalf("connected: fields %v actions %v", n.Fields, actions(n))
	}
	if _, ok := n.Fields["hint"]; ok {
		t.Fatal("hint shown while connected")
	}
	e.ghErr = errors.New("no GitHub token")
	n = e.get("connection:github")
	if n.Fields["state"] != disconnected || n.Fields["hint"] != "run gh auth login" || len(n.Actions) != 0 {
		t.Fatalf("disconnected: fields %v actions %v", n.Fields, actions(n))
	}
}

func TestUnknownConnection(t *testing.T) {
	e := newEnv(t, nil)
	if _, err := e.tree.Get(e.t.Context(), user, "connection:jira", 0); !errors.Is(err, tree.ErrNotFound) {
		t.Fatalf("err %v", err)
	}
}
