// Package connections signs layer8 in to outside services on the user's behalf and keeps the credentials in the Keychain.
package connections

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/crashPopeye/layer8/internal/tree"
)

const (
	disconnected = "disconnected"
	connecting   = "connecting"
	connected    = "connected"
	reconnect    = "reconnect"
)

// Options configures Register.
type Options struct {
	Providers []Provider
	Callback  string
	HTTP      *http.Client
	Vault     Vault
	Open      func(ctx context.Context, url string) error
	UsedBy    func(provider string) []string
	Now       func() time.Time
}

// Vault stores one secret per connection name.
type Vault interface {
	Load(name string) ([]byte, error)
	Save(name string, secret []byte) error
	Delete(name string) error
}

// ErrNoSecret is returned by a Vault that holds nothing for a name.
var ErrNoSecret = errors.New("no secret")

type grant struct {
	Access  string    `json:"access"`
	Refresh string    `json:"refresh"`
	Expiry  time.Time `json:"expiry"`
	Account string    `json:"account"`
	Scopes  string    `json:"scopes"`
}

type flow struct {
	state, verifier string
	expires         time.Time
}

type conn struct {
	Provider
	mu      sync.Mutex
	state   string
	grant   *grant
	pending *flow
	gh      struct{ token, account string }
}

// Service owns the connection nodes: the built-in ones from Options.Providers first, then the ones Sync manages.
type Service struct {
	tree    *tree.Tree
	o       Options
	mu      sync.RWMutex
	conns   []*conn
	builtin int
}

// Register adds the connections and connection kinds, loading each OAuth connection's grant from the vault.
func Register(t *tree.Tree, o Options) *Service {
	if o.Now == nil {
		o.Now = time.Now
	}
	s := &Service{tree: t, o: o, builtin: len(o.Providers)}
	for _, p := range o.Providers {
		s.conns = append(s.conns, s.newConn(p))
	}
	t.Register(tree.Kind{
		Name:     "connections",
		Get:      func(context.Context, tree.Addr) (tree.Node, error) { return tree.Node{Title: "Connections"}, nil },
		Children: s.children,
	})
	t.Register(tree.Kind{Name: "connection", Get: s.get, Actions: []tree.Action{
		{Name: "connect", Help: "Sign in to the service in the browser", When: s.oauthIn(disconnected, reconnect), Run: s.guarded(s.connect)},
		{Name: "cancel", Help: "Stop waiting for the browser sign-in", When: s.oauthIn(connecting), Run: s.guarded(s.cancel)},
		{Name: "disconnect", Help: "Revoke access and forget the credential", When: s.oauthIn(connected, reconnect), Run: s.guarded(s.disconnect)},
	}})
	return s
}

func (s *Service) newConn(p Provider) *conn {
	c := &conn{Provider: p, state: disconnected}
	if p.OAuth != nil {
		c.grant = load(s.o.Vault, p.Name)
		if c.grant != nil {
			c.state = connected
		}
	}
	return c
}

// Sync makes the plugin connections match ps: new ones are added, changed ones keep their grant, missing ones are revoked and deleted from the vault.
func (s *Service) Sync(ctx context.Context, ps []Provider) {
	s.mu.Lock()
	old := s.conns[s.builtin:]
	next := slices.Clone(s.conns[:s.builtin])
	for _, p := range ps {
		next = append(next, s.renew(old, p))
	}
	s.conns = next
	s.mu.Unlock()
	for _, c := range old {
		if !slices.ContainsFunc(ps, func(p Provider) bool { return p.Name == c.Name }) {
			if _, err := s.forget(ctx, c); err != nil {
				slog.Warn("connection credential not deleted", "connection", c.Name, "err", err)
			}
		}
	}
	s.tree.Changed("connections")
}

func (s *Service) renew(old []*conn, p Provider) *conn {
	i := slices.IndexFunc(old, func(c *conn) bool { return c.Name == p.Name })
	if i < 0 {
		return s.newConn(p)
	}
	c := old[i]
	if reflect.DeepEqual(c.Provider, p) {
		return c
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	return &conn{Provider: p, state: c.state, grant: c.grant, pending: c.pending}
}

func load(v Vault, name string) *grant {
	raw, err := v.Load(name)
	if err != nil {
		if !errors.Is(err, ErrNoSecret) {
			slog.Warn("connection credential unreadable", "connection", name, "err", err)
		}
		return nil
	}
	var g grant
	if err := json.Unmarshal(raw, &g); err != nil {
		slog.Warn("connection credential corrupt", "connection", name, "err", err)
		return nil
	}
	return &g
}

func (s *Service) find(name string) *conn {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, c := range s.conns {
		if c.Name == name {
			return c
		}
	}
	return nil
}

func (s *Service) children(ctx context.Context, _ tree.Addr) ([]tree.Summary, error) {
	s.mu.RLock()
	conns := slices.Clone(s.conns)
	s.mu.RUnlock()
	list := make([]tree.Summary, len(conns))
	for i, c := range conns {
		state, _ := s.status(ctx, c)
		list[i] = tree.Summary{Addr: tree.Addr("connection:" + c.Name), Title: c.Title, Status: state}
	}
	return list, nil
}

func (s *Service) get(ctx context.Context, addr tree.Addr) (tree.Node, error) {
	c := s.find(addr.Path())
	if c == nil {
		return tree.Node{}, fmt.Errorf("%w: %s", tree.ErrNotFound, addr)
	}
	state, account := s.status(ctx, c)
	usedBy := []string{}
	if s.o.UsedBy != nil {
		usedBy = append(usedBy, s.o.UsedBy(c.Name)...)
	}
	fields := map[string]any{"provider": c.Name, "title": c.Title, "state": state, "account": account, "usedBy": usedBy}
	if c.OAuth != nil {
		fields["scopes"] = c.OAuth.Scopes
		if u, err := url.Parse(c.OAuth.AuthorizeURL); err == nil {
			fields["host"] = u.Host
		}
	} else {
		fields["via"] = "gh"
		if state == disconnected {
			fields["hint"] = "run gh auth login"
		}
	}
	return tree.Node{Title: c.Title, Fields: fields}, nil
}

func (s *Service) status(ctx context.Context, c *conn) (state, account string) {
	if c.OAuth == nil {
		return s.ghStatus(ctx, c)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.state == connecting && !s.o.Now().Before(c.pending.expires) {
		c.settle()
	}
	if c.grant != nil {
		account = c.grant.Account
	}
	return c.state, account
}

func (s *Service) ghStatus(ctx context.Context, c *conn) (string, string) {
	token, err := c.Token(ctx)
	if err != nil {
		return disconnected, ""
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.gh.token != token {
		account, err := c.Account(ctx, s.o.HTTP, c.API, token)
		if err != nil {
			slog.Warn("connection account lookup failed", "connection", c.Name, "err", err)
			return connected, ""
		}
		c.gh.token, c.gh.account = token, account
	}
	return connected, c.gh.account
}

func (c *conn) settle() {
	c.pending = nil
	c.state = disconnected
	if c.grant != nil {
		c.state = reconnect
	}
}

func (s *Service) oauthIn(states ...string) func(tree.Node) bool {
	return func(n tree.Node) bool {
		c := s.find(n.Addr.Path())
		if c == nil || c.OAuth == nil {
			return false
		}
		for _, st := range states {
			if n.Fields["state"] == st {
				return true
			}
		}
		return false
	}
}

type run func(ctx context.Context, c *conn) (string, error)

func (s *Service) guarded(f run) func(context.Context, tree.Node, json.RawMessage, tree.Actor) (tree.Result, error) {
	return func(ctx context.Context, n tree.Node, _ json.RawMessage, by tree.Actor) (tree.Result, error) {
		c := s.find(n.Addr.Path())
		if c == nil {
			return tree.Result{}, fmt.Errorf("%w: %s", tree.ErrNotFound, n.Addr)
		}
		if by.Kind == "session" || by.Kind == "mcp" {
			return tree.Result{}, errors.New("agents can read connections but not change them")
		}
		if foreign(by, c.Name) {
			return tree.Result{}, errForeign(by, c.Name)
		}
		msg, err := f(ctx, c)
		if err != nil {
			return tree.Result{}, err
		}
		s.tree.Changed("connections")
		return tree.Result{Message: msg}, nil
	}
}

func (s *Service) cancel(_ context.Context, c *conn) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.settle()
	return c.state, nil
}

// foreign reports whether by is a plugin other than the one that owns the connection name.
func foreign(by tree.Actor, name string) bool {
	return by.Kind == "plugin" && by.ID != name
}

func errForeign(by tree.Actor, name string) error {
	return fmt.Errorf("plugin %s cannot use connection %s", by.ID, name)
}

func (s *Service) disconnect(ctx context.Context, c *conn) (string, error) {
	revoked, err := s.forget(ctx, c)
	if err != nil {
		return "", err
	}
	if !revoked {
		return fmt.Sprintf("disconnected; %s did not confirm revocation", c.Title), nil
	}
	return disconnected, nil
}

// forget revokes c's grant, best effort, then deletes it from the vault and resets c.
func (s *Service) forget(ctx context.Context, c *conn) (revoked bool, err error) {
	c.mu.Lock()
	g := c.grant
	c.mu.Unlock()
	revoked = g == nil || s.revoke(ctx, c, g.Access)
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := s.o.Vault.Delete(c.Name); err != nil && !errors.Is(err, ErrNoSecret) {
		return revoked, err
	}
	c.grant, c.pending, c.state = nil, nil, disconnected
	return revoked, nil
}
