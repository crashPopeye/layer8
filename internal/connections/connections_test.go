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
	"sync/atomic"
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

const (
	acme     = "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11"
	acmeAddr = tree.Addr("connection:" + acme)
)

type fakeAPI struct {
	*httptest.Server
	mu         sync.Mutex
	forms      []url.Values
	revokeCode int
	revoked    atomic.Int32
}

func newFakeAPI(t *testing.T) *fakeAPI {
	f := &fakeAPI{revokeCode: http.StatusOK}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /oauth/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		f.mu.Lock()
		f.forms = append(f.forms, r.PostForm)
		f.mu.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"access_token": "acme_oauth_7c9", "refresh_token": "acme_refresh_2d4", "expires_in": 86399, "scope": "read,write"})
	})
	mux.HandleFunc("POST /oauth/revoke", func(w http.ResponseWriter, r *http.Request) {
		f.revoked.Add(1)
		w.WriteHeader(f.revokeCode)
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
	acme   *fakeAPI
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
	e := &env{t: t, tree: tree.New(db), vault: &mapVault{items: stored}, acme: newFakeAPI(t), now: testNow}
	e.svc = Register(e.tree, Options{
		Providers: []Provider{
			{Name: "github", Title: "GitHub", API: e.acme.URL, Account: githubAccount, Token: func(context.Context) (string, error) { return "gho_abc", e.ghErr }},
		},
		Callback: "http://127.0.0.1:7979/oauth/callback",
		HTTP:     http.DefaultClient,
		Vault:    e.vault,
		Open:     func(_ context.Context, u string) error { e.opened = append(e.opened, u); return nil },
		Now:      func() time.Time { return e.now },
	})
	e.svc.Sync(t.Context(), []Provider{e.provider(acme)})
	return e
}

func (e *env) provider(name string) Provider {
	api := e.acme.URL
	return Provider{Name: name, Title: "Acme", API: api, OAuth: &OAuth{
		ClientID: "3f1c", AuthorizeURL: "https://acme.test/oauth/authorize", TokenURL: api + "/oauth/token", RevokeURL: api + "/oauth/revoke", Scopes: "read,write"}}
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
	raw, _ := json.Marshal(grant{Access: "acme_oauth_7c9", Refresh: "acme_refresh_2d4", Account: "alex@scoreplay.io", Scopes: "read,write"})
	return map[string][]byte{acme: raw}
}

func TestStartStateComesFromVault(t *testing.T) {
	n := newEnv(t, nil).get(acmeAddr)
	if n.Fields["state"] != disconnected || !slices.Equal(actions(n), []string{"connect"}) {
		t.Fatalf("empty vault: state %v actions %v", n.Fields["state"], actions(n))
	}
	n = newEnv(t, storedGrant()).get(acmeAddr)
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
		{Addr: "connection:github", Kind: "connection", Title: "GitHub", Status: connected},
		{Addr: acmeAddr, Kind: "connection", Title: "Acme", Status: connected},
	}
	if !reflect.DeepEqual(n.Children, want) {
		t.Fatalf("children %+v", n.Children)
	}
}

func TestActionsPerState(t *testing.T) {
	e := newEnv(t, nil)
	if r := e.do(acmeAddr, "connect", user); !r.OK || r.Message != "finish in your browser" {
		t.Fatalf("connect: %+v", r)
	}
	n := e.get(acmeAddr)
	if n.Fields["state"] != connecting || !slices.Equal(actions(n), []string{"cancel"}) {
		t.Fatalf("connecting: state %v actions %v", n.Fields["state"], actions(n))
	}
	if r := e.do(acmeAddr, "cancel", user); !r.OK {
		t.Fatalf("cancel: %+v", r)
	}
	if n := e.get(acmeAddr); n.Fields["state"] != disconnected {
		t.Fatalf("after cancel: %v", n.Fields["state"])
	}
	if r := e.do(acmeAddr, "disconnect", user); r.OK {
		t.Fatalf("disconnect while disconnected: %+v", r)
	}
}

func TestPendingFlowExpires(t *testing.T) {
	e := newEnv(t, nil)
	e.do(acmeAddr, "connect", user)
	e.now = e.now.Add(flowTTL)
	if n := e.get(acmeAddr); n.Fields["state"] != disconnected {
		t.Fatalf("after ttl: %v", n.Fields["state"])
	}
}

func TestAgentsCannotChangeConnections(t *testing.T) {
	e := newEnv(t, nil)
	for _, by := range []tree.Actor{{Kind: "session", ID: "9c41e0aa"}, {Kind: "mcp"}} {
		r := e.do(acmeAddr, "connect", by)
		if r.OK || r.Message != "agents can read connections but not change them" {
			t.Fatalf("%s: %+v", by, r)
		}
	}
	other := tree.Actor{Kind: "plugin", ID: "0b7e4d21-9c3a-4f6e-8d15-7a2c9e0f4b38"}
	if r := e.do(acmeAddr, "connect", other); r.OK || r.Message != "plugin "+other.ID+" cannot use connection "+acme {
		t.Fatalf("other plugin: %+v", r)
	}
	if r := e.do(acmeAddr, "connect", tree.Actor{Kind: "plugin", ID: acme}); !r.OK {
		t.Fatalf("own plugin: %+v", r)
	}
}

func TestDisconnectDeletesEvenWhenRevokeFails(t *testing.T) {
	e := newEnv(t, storedGrant())
	e.acme.revokeCode = http.StatusInternalServerError
	r := e.do(acmeAddr, "disconnect", user)
	if !r.OK || r.Message != "disconnected; Acme did not confirm revocation" {
		t.Fatalf("disconnect: %+v", r)
	}
	if _, err := e.vault.Load(acme); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("vault still holds acme: %v", err)
	}
	if n := e.get(acmeAddr); n.Fields["state"] != disconnected || n.Fields["account"] != "" {
		t.Fatalf("after disconnect: %v", n.Fields)
	}
}

func TestDisconnectConfirmed(t *testing.T) {
	e := newEnv(t, storedGrant())
	if r := e.do(acmeAddr, "disconnect", user); !r.OK || r.Message != disconnected {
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

func TestSyncAddsWithHost(t *testing.T) {
	n := newEnv(t, nil).get(acmeAddr)
	if n.Fields["host"] != "acme.test" || n.Fields["title"] != "Acme" || n.Fields["state"] != disconnected {
		t.Fatalf("fields %v", n.Fields)
	}
}

func TestSyncRemovesAndForgets(t *testing.T) {
	e := newEnv(t, storedGrant())
	e.svc.Sync(t.Context(), nil)
	if e.acme.revoked.Load() != 1 {
		t.Fatalf("revoked %d times, want 1", e.acme.revoked.Load())
	}
	if _, err := e.vault.Load(acme); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("vault still holds acme: %v", err)
	}
	if _, err := e.tree.Get(t.Context(), user, acmeAddr, 0); !errors.Is(err, tree.ErrNotFound) {
		t.Fatalf("node still there: %v", err)
	}
	children := e.get("connections").Children
	if len(children) != 1 || children[0].Addr != "connection:github" {
		t.Fatalf("children %+v", children)
	}
}

func TestSyncChangeKeepsGrant(t *testing.T) {
	e := newEnv(t, storedGrant())
	p := e.provider(acme)
	p.OAuth.Scopes = "read"
	e.svc.Sync(t.Context(), []Provider{p})
	n := e.get(acmeAddr)
	if n.Fields["state"] != connected || n.Fields["account"] != "alex@scoreplay.io" || n.Fields["scopes"] != "read" {
		t.Fatalf("fields %v", n.Fields)
	}
	if e.acme.revoked.Load() != 0 {
		t.Fatal("revoked a kept connection")
	}
}
