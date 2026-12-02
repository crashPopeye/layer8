package connections

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	"github.com/crashPopeye/layer8/internal/config"
)

// Provider is one service a connection reaches. Exactly one of OAuth or Token is set; Account is optional.
type Provider struct {
	Name, Title, API string
	OAuth            *OAuth
	Token            func(ctx context.Context) (string, error)
	Account          func(ctx context.Context, c *http.Client, api, token string) (string, error)
}

// OAuth is a provider's authorization-code flow for a public client using PKCE.
type OAuth struct{ ClientID, AuthorizeURL, TokenURL, RevokeURL, Scopes string }

// GitHub returns the one built-in connection: GitHub through gh.
func GitHub(cfg config.Config, ghToken func(ctx context.Context) (string, error)) Provider {
	return Provider{Name: "github", Title: "GitHub", API: cfg.GitHubAPI, Token: ghToken, Account: githubAccount}
}

func githubAccount(ctx context.Context, c *http.Client, api, token string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, api+"/user", nil)
	if err != nil {
		return "", err
	}
	var out struct{ Login string }
	err = callJSON(c, req, token, &out)
	return out.Login, err
}

func callJSON(c *http.Client, req *http.Request, token string, out any) error {
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("%s %s: %s %s", req.Method, req.URL.Path, resp.Status, bytes.TrimSpace(body))
	}
	return json.NewDecoder(resp.Body).Decode(out)
}
