package connections

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/crashPopeye/layer8/internal/tree"
)

const flowTTL = 10 * time.Minute

func (s *Service) connect(ctx context.Context, c *conn) (string, error) {
	if c.OAuth.ClientID == "" {
		return "", fmt.Errorf("%s: no client id configured", c.Name)
	}
	f := &flow{state: randomToken(), verifier: randomToken(), expires: s.o.Now().Add(flowTTL)}
	c.mu.Lock()
	c.pending, c.state = f, connecting
	c.mu.Unlock()
	if err := s.o.Open(ctx, s.authorizeURL(c, f)); err != nil {
		c.mu.Lock()
		if c.pending == f {
			c.settle()
		}
		c.mu.Unlock()
		return "", err
	}
	return "finish in your browser", nil
}

func (s *Service) authorizeURL(c *conn, f *flow) string {
	sum := sha256.Sum256([]byte(f.verifier))
	return c.OAuth.AuthorizeURL + "?" + url.Values{
		"client_id":             {c.OAuth.ClientID},
		"redirect_uri":          {s.redirect(c)},
		"response_type":         {"code"},
		"scope":                 {c.OAuth.Scopes},
		"state":                 {f.state},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(sum[:])},
		"code_challenge_method": {"S256"},
		"prompt":                {"consent"},
	}.Encode()
}

func (s *Service) redirect(c *conn) string {
	return s.o.Callback + "/" + c.Name
}

func randomToken() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// ServeCallback serves GET /oauth/callback/{id}, where the browser lands after the user consents or refuses.
func (s *Service) ServeCallback(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	c := s.find(r.PathValue("id"))
	f := s.claim(c, q.Get("state"))
	if f == nil {
		page(w, http.StatusBadRequest, "This sign-in link is unknown or expired. Start again from layer8.")
		return
	}
	g, err := s.complete(r.Context(), c, f, q)
	c.mu.Lock()
	if err != nil {
		c.settle()
	} else {
		c.grant, c.state = g, connected
	}
	c.mu.Unlock()
	s.tree.Changed(tree.Addr("connection:"+c.Name), "connections")
	if err != nil {
		page(w, http.StatusBadRequest, fmt.Sprintf("%s: %v. Start again from layer8.", c.Title, err))
		return
	}
	as := ""
	if g.Account != "" {
		as = " as " + g.Account
	}
	page(w, http.StatusOK, fmt.Sprintf("Connected to %s%s. You can close this tab.", c.Title, as))
}

// claim takes c's pending flow when state matches it and it has not expired.
func (s *Service) claim(c *conn, state string) *flow {
	if c == nil || c.OAuth == nil {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	f := c.pending
	if f == nil || f.state != state || !s.o.Now().Before(f.expires) {
		return nil
	}
	c.pending = nil
	return f
}

func (s *Service) complete(ctx context.Context, c *conn, f *flow, q url.Values) (*grant, error) {
	if e := q.Get("error"); e != "" {
		return nil, errors.New(e)
	}
	g, err := s.exchange(ctx, c, url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {q.Get("code")},
		"redirect_uri":  {s.redirect(c)},
		"client_id":     {c.OAuth.ClientID},
		"code_verifier": {f.verifier},
	})
	if err != nil {
		return nil, err
	}
	if c.Account != nil {
		if g.Account, err = c.Account(ctx, s.o.HTTP, c.API, g.Access); err != nil {
			return nil, err
		}
	}
	raw, _ := json.Marshal(g)
	if err := s.o.Vault.Save(c.Name, raw); err != nil {
		return nil, err
	}
	return g, nil
}

func (s *Service) exchange(ctx context.Context, c *conn, form url.Values) (*grant, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.OAuth.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	resp, err := s.o.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, &exchangeError{resp.StatusCode, fmt.Sprintf("token exchange: %s %s", resp.Status, bytes.TrimSpace(body))}
	}
	var t struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		ExpiresIn    int    `json:"expires_in"`
		Scope        string `json:"scope"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&t); err != nil {
		return nil, fmt.Errorf("token exchange: %w", err)
	}
	if t.AccessToken == "" {
		return nil, errors.New("token exchange: no access token")
	}
	g := &grant{Access: t.AccessToken, Refresh: t.RefreshToken, Scopes: t.Scope}
	if t.ExpiresIn > 0 {
		g.Expiry = s.o.Now().Add(time.Duration(t.ExpiresIn) * time.Second)
	}
	return g, nil
}

type exchangeError struct {
	code int
	msg  string
}

func (e *exchangeError) Error() string { return e.msg }

// token returns the bearer for c. An OAuth grant is refreshed when it expires within a minute or when the caller saw stale rejected.
func (s *Service) token(ctx context.Context, c *conn, stale string) (string, error) {
	if c.OAuth == nil {
		token, err := c.Token(ctx)
		if err != nil {
			return "", &notConnected{c.Name, disconnected}
		}
		return token, nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.state != connected {
		return "", &notConnected{c.Name, c.state}
	}
	g := c.grant
	if g.Access != stale && (g.Expiry.IsZero() || s.o.Now().Add(time.Minute).Before(g.Expiry)) {
		return g.Access, nil
	}
	if g.Refresh == "" {
		return "", s.lost(c)
	}
	fresh, err := s.exchange(ctx, c, url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {g.Refresh},
		"client_id":     {c.OAuth.ClientID},
	})
	var rejected *exchangeError
	if errors.As(err, &rejected) && (rejected.code == http.StatusBadRequest || rejected.code == http.StatusUnauthorized) {
		return "", s.lost(c)
	}
	if err != nil {
		return "", err
	}
	fresh.Account = g.Account
	if fresh.Refresh == "" {
		fresh.Refresh = g.Refresh
	}
	c.grant = fresh
	raw, _ := json.Marshal(fresh)
	if err := s.o.Vault.Save(c.Name, raw); err != nil {
		slog.Error("refreshed connection credential not saved", "connection", c.Name, "err", err)
	}
	return fresh.Access, nil
}

// lost moves c, whose mutex is held, to reconnect after the provider refused its grant.
func (s *Service) lost(c *conn) error {
	c.state = reconnect
	s.tree.Changed(tree.Addr("connection:"+c.Name), "connections")
	return &notConnected{c.Name, reconnect}
}

func (s *Service) revoke(ctx context.Context, c *conn, token string) bool {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.OAuth.RevokeURL, strings.NewReader(url.Values{"token": {token}}.Encode()))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := s.o.HTTP.Do(req)
	if err != nil {
		slog.Warn("connection revoke failed", "connection", c.Name, "err", err)
		return false
	}
	resp.Body.Close()
	return resp.StatusCode/100 == 2
}

var pageTmpl = template.Must(template.New("page").Parse(`<!doctype html><meta charset="utf-8"><title>layer8</title>
<body style="font:16px -apple-system,system-ui,sans-serif;margin:4em auto;max-width:32em"><p>{{.}}</p></body>`))

func page(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(code)
	pageTmpl.Execute(w, msg)
}
