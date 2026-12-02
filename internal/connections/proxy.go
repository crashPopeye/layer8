package connections

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/tree"
)

const maxBody = 10 << 20

type notConnected struct{ name, state string }

func (e *notConnected) Error() string {
	if e.state == reconnect {
		return "reconnect needed: " + e.name
	}
	return "not connected: " + e.name
}

// ServeProxy serves /api/connections/{name}/{path...}: the request goes to the provider's API with the connection's bearer token.
func (s *Service) ServeProxy(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	c := s.find(name)
	if c == nil {
		fail(w, name, http.StatusNotFound, fmt.Sprintf("no connection %q", name), "")
		return
	}
	if by := tree.ParseActor(r.Header.Get("X-Layer8-Actor")); foreign(by, name) {
		fail(w, name, http.StatusForbidden, errForeign(by, name).Error(), "")
		return
	}
	target, err := upstream(c.API, r.PathValue("path"), r.URL.RawQuery)
	if err != nil {
		fail(w, name, http.StatusBadRequest, err.Error(), "")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		code := http.StatusBadRequest
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			code = http.StatusRequestEntityTooLarge
		}
		fail(w, name, code, err.Error(), "")
		return
	}
	resp, used, err := s.forward(r, c, target, body, "")
	if err == nil && resp.StatusCode == http.StatusUnauthorized && c.OAuth != nil {
		resp.Body.Close()
		resp, _, err = s.forward(r, c, target, body, used)
	}
	if nc, ok := errors.AsType[*notConnected](err); ok {
		fail(w, name, http.StatusConflict, nc.Error(), nc.state)
		return
	}
	if err != nil {
		fail(w, name, http.StatusBadGateway, fmt.Sprintf("%s: %v", name, err), "")
		return
	}
	defer resp.Body.Close()
	for _, h := range []string{"Content-Type", "Link", "ETag"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	io.Copy(w, resp.Body)
}

func (s *Service) forward(r *http.Request, c *conn, target string, body []byte, stale string) (*http.Response, string, error) {
	token, err := s.token(r.Context(), c, stale)
	if err != nil {
		return nil, "", err
	}
	req, err := http.NewRequestWithContext(r.Context(), r.Method, target, bytes.NewReader(body))
	if err != nil {
		return nil, "", err
	}
	for _, h := range []string{"Content-Type", "Accept"} {
		if v := r.Header.Get(h); v != "" {
			req.Header.Set(h, v)
		}
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := s.o.HTTP.Do(req)
	return resp, token, err
}

func upstream(api, path, query string) (string, error) {
	if slices.Contains(strings.Split(path, "/"), "..") {
		return "", fmt.Errorf("path %q leaves the API", path)
	}
	u, err := url.Parse(api)
	if err != nil {
		return "", err
	}
	u.Path = strings.TrimSuffix(u.Path, "/") + "/" + path
	u.RawPath, u.RawQuery = "", query
	return u.String(), nil
}

func fail(w http.ResponseWriter, name string, code int, msg, state string) {
	body := map[string]string{"error": msg}
	if state != "" {
		body["state"] = state
	}
	w.Header().Set("X-Layer8-Connection", name)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(body)
}
