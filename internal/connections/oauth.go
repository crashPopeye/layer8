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
		page(w, http.StatusBadRequest, notice{"Sign-in link expired", "This sign-in link is unknown or expired. Start again from layer8."})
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
		page(w, http.StatusBadRequest, notice{"Couldn't connect to " + c.Title, fmt.Sprintf("%v. Start again from layer8.", err)})
		return
	}
	as := ""
	if g.Account != "" {
		as = " as " + g.Account
	}
	page(w, http.StatusOK, notice{"Connected to " + c.Title + as, "Plugins can now use your " + c.Title + " account. You can head back to layer8."})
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

// notice is what the callback page tells the user: a headline and the detail under it.
type notice struct {
	Title, Detail string
}

var pageTmpl = template.Must(template.New("page").Parse(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.Title}} · layer8</title>
<style>
:root{color-scheme:dark;--bg:#111113;--fg:#ededef;--card:#18181b;--border:#2a2a2f;--muted:#9a9aa2;--primary:#f9c1ce;--on-primary:#7d133a}
@media (prefers-color-scheme:light){:root{color-scheme:light;--bg:#fff;--fg:#141416;--card:#f7f7f8;--border:#e4e4e7;--muted:#6b6b73;--primary:#7d133a;--on-primary:#fff}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:15px/1.5 ui-sans-serif,-apple-system,"Inter",system-ui,sans-serif}
main{width:min(26rem,calc(100vw - 3rem));padding:2rem;border:1px solid var(--border);border-radius:.875rem;background:var(--card)}
.brand{display:flex;align-items:center;gap:.5rem;margin:0 0 1.5rem;font:600 13px ui-monospace,"JetBrains Mono","SF Mono",monospace;color:var(--muted)}
h1{margin:0 0 .5rem;font-size:1.25rem;font-weight:600}
p{margin:0;color:var(--muted)}
a{display:inline-block;margin-top:1.5rem;padding:.5rem 1rem;border-radius:.5rem;background:var(--primary);color:var(--on-primary);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
</style>
<main>
<p class="brand"><svg width="28" height="28" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="185" fill="#7d133a"/><g transform="translate(384.5 265) scale(2.548)"><rect width="100" height="89" rx="18" fill="#f9c1ce"/><rect x="21" y="89" width="7" height="16" fill="#fff"/><rect x="72" y="89" width="7" height="16" fill="#fff"/><rect y="105" width="100" height="89" rx="18" fill="#f9c1ce"/></g></svg>layer8</p>
<h1>{{.Title}}</h1>
<p>{{.Detail}}</p>
<a href="layer8://" onclick="setTimeout(()=>window.close(),300)">Back to layer8</a>
</main>
</html>`))

func page(w http.ResponseWriter, code int, n notice) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(code)
	pageTmpl.Execute(w, n)
}
