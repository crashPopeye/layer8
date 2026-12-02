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

// Provider is one service a connection reaches. Exactly one of OAuth or Token is set.
type Provider struct {
	Name, Title, API string
	OAuth            *OAuth
	Token            func(ctx context.Context) (string, error)
	Account          func(ctx context.Context, c *http.Client, api, token string) (string, error)
}

// OAuth is a provider's authorization-code flow for a public client using PKCE.
type OAuth struct{ ClientID, AuthorizeURL, TokenURL, RevokeURL, Scopes string }

var linearClientID = ""

// Providers returns the connections layer8 knows: Linear through OAuth and GitHub through gh.
func Providers(cfg config.Config, ghToken func(ctx context.Context) (string, error)) []Provider {
	return []Provider{
		{Name: "linear", Title: "Linear", API: "https://api.linear.app", Account: linearAccount, OAuth: &OAuth{
			ClientID:     linearClientID,
			AuthorizeURL: "https://linear.app/oauth/authorize",
			TokenURL:     "https://api.linear.app/oauth/token",
			RevokeURL:    "https://api.linear.app/oauth/revoke",
			Scopes:       "read,write",
		}},
		{Name: "github", Title: "GitHub", API: cfg.GitHubAPI, Token: ghToken, Account: githubAccount},
	}
}

func linearAccount(ctx context.Context, c *http.Client, api, token string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, api+"/graphql", bytes.NewBufferString(`{"query":"{ viewer { email } }"}`))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	var out struct {
		Data struct{ Viewer struct{ Email string } }
	}
	err = callJSON(c, req, token, &out)
	return out.Data.Viewer.Email, err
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
