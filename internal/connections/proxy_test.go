package connections

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var testNow = time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)

type upstreamAPI struct {
	*httptest.Server
	refreshes   atomic.Int32
	refreshCode int
	valid       []string
	hits        atomic.Int32
}

type echo struct {
	Method, Path, Query, Authorization, Cookie, ContentType, Actor, Body string
}

func newUpstream(t *testing.T, e *env) *upstreamAPI {
	u := &upstreamAPI{refreshCode: http.StatusOK, valid: []string{"Bearer acme_oauth_7c9", "Bearer acme_oauth_new", "Bearer gho_abc"}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /oauth/token", func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		if r.PostForm.Get("grant_type") != "refresh_token" || r.PostForm.Get("refresh_token") != "acme_refresh_2d4" || r.PostForm.Get("client_id") != "3f1c" {
			t.Errorf("refresh form %v", r.PostForm)
		}
		u.refreshes.Add(1)
		time.Sleep(10 * time.Millisecond)
		if u.refreshCode != http.StatusOK {
			http.Error(w, `{"error":"invalid_grant"}`, u.refreshCode)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"access_token": "acme_oauth_new", "refresh_token": "acme_refresh_new", "expires_in": 86399})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		u.hits.Add(1)
		if !slices.Contains(u.valid, r.Header.Get("Authorization")) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Link", `<https://api.github.com/user/repos?page=2>; rel="next"`)
		w.Header().Set("ETag", `"a1b2"`)
		w.Header().Set("Set-Cookie", "upstream=1")
		json.NewEncoder(w).Encode(echo{r.Method, r.URL.Path, r.URL.RawQuery, r.Header.Get("Authorization"), r.Header.Get("Cookie"),
			r.Header.Get("Content-Type"), r.Header.Get("X-Layer8-Actor"), string(body)})
	})
	u.Server = httptest.NewServer(mux)
	t.Cleanup(u.Close)
	for _, c := range e.svc.conns {
		c.API = u.URL
		if c.OAuth != nil {
			c.OAuth.TokenURL = u.URL + "/oauth/token"
		}
	}
	return u
}

func withExpiry(expiry time.Time) map[string][]byte {
	raw, _ := json.Marshal(grant{Access: "acme_oauth_7c9", Refresh: "acme_refresh_2d4", Account: "alex@scoreplay.io", Expiry: expiry})
	return map[string][]byte{acme: raw}
}

func (e *env) proxy(method, path string, body io.Reader, header http.Header) *httptest.ResponseRecorder {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/connections/{name}/{path...}", e.svc.ServeProxy)
	r := httptest.NewRequest(method, path, body)
	for k, v := range header {
		r.Header[k] = v
	}
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	return w
}

func decodeEcho(t *testing.T, w *httptest.ResponseRecorder) echo {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("status %d: %s", w.Code, w.Body)
	}
	var got echo
	if err := json.NewDecoder(w.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	return got
}

func errorBody(t *testing.T, w *httptest.ResponseRecorder, code int) map[string]string {
	t.Helper()
	if w.Code != code || w.Header().Get("X-Layer8-Connection") == "" {
		t.Fatalf("status %d header %q, want %d: %s", w.Code, w.Header().Get("X-Layer8-Connection"), code, w.Body)
	}
	var body map[string]string
	json.NewDecoder(w.Body).Decode(&body)
	return body
}

func TestProxyInjectsBearer(t *testing.T) {
	e := newEnv(t, storedGrant())
	newUpstream(t, e)
	w := e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql?first=5", strings.NewReader(`{"query":"{ viewer { email } }"}`), http.Header{
		"Authorization":  {"Bearer daemon-token"},
		"Cookie":         {"session=abc"},
		"Content-Type":   {"application/json"},
		"X-Layer8-Actor": {"plugin:6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11"},
	})
	got := decodeEcho(t, w)
	want := echo{"POST", "/graphql", "first=5", "Bearer acme_oauth_7c9", "", "application/json", "", `{"query":"{ viewer { email } }"}`}
	if got != want {
		t.Fatalf("upstream saw %+v, want %+v", got, want)
	}
	if w.Header().Get("Link") == "" || w.Header().Get("ETag") != `"a1b2"` || w.Header().Get("Set-Cookie") != "" {
		t.Fatalf("response headers %v", w.Header())
	}
}

func TestUpstreamURL(t *testing.T) {
	got, err := upstream("https://ghe.example.com/api/v3/", "repos/acme/api/pulls", "state=open&per_page=5")
	if err != nil || got != "https://ghe.example.com/api/v3/repos/acme/api/pulls?state=open&per_page=5" {
		t.Fatalf("upstream = %q, %v", got, err)
	}
	for _, path := range []string{"..", "../admin", "repos/../../admin"} {
		if _, err := upstream("https://api.acme.test", path, ""); err == nil {
			t.Errorf("%q escaped the API", path)
		}
	}
}

func TestProxyRefusesEscapes(t *testing.T) {
	e := newEnv(t, storedGrant())
	u := newUpstream(t, e)
	for _, path := range []string{"/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/..%2F..%2Fadmin", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/%2E%2E/admin"} {
		errorBody(t, e.proxy("GET", path, nil, nil), http.StatusBadRequest)
	}
	if u.hits.Load() != 0 {
		t.Fatalf("upstream hit %d times", u.hits.Load())
	}
}

func TestProxyUnknownAndDisconnected(t *testing.T) {
	e := newEnv(t, nil)
	newUpstream(t, e)
	if body := errorBody(t, e.proxy("GET", "/api/connections/jira/myself", nil, nil), http.StatusNotFound); body["error"] != `no connection "jira"` {
		t.Fatalf("unknown: %v", body)
	}
	body := errorBody(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil), http.StatusConflict)
	if body["error"] != "not connected: "+acme || body["state"] != disconnected {
		t.Fatalf("disconnected: %v", body)
	}
}

func TestProxyRefreshesNearExpiry(t *testing.T) {
	e := newEnv(t, withExpiry(testNow.Add(30*time.Second)))
	u := newUpstream(t, e)
	if got := decodeEcho(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil)); got.Authorization != "Bearer acme_oauth_new" {
		t.Fatalf("authorization %q", got.Authorization)
	}
	decodeEcho(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil))
	if n := u.refreshes.Load(); n != 1 {
		t.Fatalf("refreshes %d, want 1", n)
	}
	var g grant
	raw, _ := e.vault.Load(acme)
	json.Unmarshal(raw, &g)
	if g.Access != "acme_oauth_new" || g.Refresh != "acme_refresh_new" || g.Account != "alex@scoreplay.io" || !g.Expiry.Equal(e.now.Add(86399*time.Second)) {
		t.Fatalf("saved grant %+v", g)
	}
}

func TestProxyRetriesOnceAfter401(t *testing.T) {
	e := newEnv(t, storedGrant())
	u := newUpstream(t, e)
	u.valid = []string{"Bearer acme_oauth_new"}
	if got := decodeEcho(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil)); got.Authorization != "Bearer acme_oauth_new" {
		t.Fatalf("authorization %q", got.Authorization)
	}
	if n := u.refreshes.Load(); n != 1 {
		t.Fatalf("refreshes %d, want 1", n)
	}

	e = newEnv(t, storedGrant())
	u = newUpstream(t, e)
	u.valid = nil
	if w := e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("status %d, want the upstream 401", w.Code)
	}
	if r, h := u.refreshes.Load(), u.hits.Load(); r != 1 || h != 2 {
		t.Fatalf("refreshes %d hits %d, want 1 and 2", r, h)
	}
}

func TestProxyRefreshRejected(t *testing.T) {
	e := newEnv(t, withExpiry(testNow))
	u := newUpstream(t, e)
	u.refreshCode = http.StatusBadRequest
	body := errorBody(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil), http.StatusConflict)
	if body["error"] != "reconnect needed: "+acme || body["state"] != reconnect {
		t.Fatalf("body %v", body)
	}
	if n := e.get(acmeAddr); n.Fields["state"] != reconnect || !slices.Equal(actions(n), []string{"connect", "disconnect"}) {
		t.Fatalf("node %v actions %v", n.Fields, actions(n))
	}
	if u.hits.Load() != 0 {
		t.Fatal("called the API without a token")
	}
}

func TestProxyRefreshesOnceUnderLoad(t *testing.T) {
	e := newEnv(t, withExpiry(testNow))
	u := newUpstream(t, e)
	var wg sync.WaitGroup
	codes := make([]int, 20)
	for i := range codes {
		wg.Go(func() {
			codes[i] = e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil).Code
		})
	}
	wg.Wait()
	if n := u.refreshes.Load(); n != 1 {
		t.Fatalf("refreshes %d, want 1", n)
	}
	for i, code := range codes {
		if code != http.StatusOK {
			t.Fatalf("call %d: %d", i, code)
		}
	}
}

func TestProxyUnreachable(t *testing.T) {
	e := newEnv(t, storedGrant())
	u := newUpstream(t, e)
	u.Close()
	body := errorBody(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", nil, nil), http.StatusBadGateway)
	if !strings.HasPrefix(body["error"], acme+": ") {
		t.Fatalf("body %v", body)
	}
}

func TestProxyBodyLimit(t *testing.T) {
	e := newEnv(t, storedGrant())
	u := newUpstream(t, e)
	errorBody(t, e.proxy("POST", "/api/connections/6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11/graphql", bytes.NewReader(make([]byte, maxBody+1)), nil), http.StatusRequestEntityTooLarge)
	if u.hits.Load() != 0 {
		t.Fatal("forwarded an oversized body")
	}
}

func TestProxyGitHub(t *testing.T) {
	e := newEnv(t, nil)
	newUpstream(t, e)
	if got := decodeEcho(t, e.proxy("GET", "/api/connections/github/user/repos?page=2", nil, nil)); got.Authorization != "Bearer gho_abc" || got.Path != "/user/repos" {
		t.Fatalf("upstream saw %+v", got)
	}
	e.ghErr = errors.New("no GitHub token")
	if body := errorBody(t, e.proxy("GET", "/api/connections/github/user", nil, nil), http.StatusConflict); body["state"] != disconnected {
		t.Fatalf("body %v", body)
	}
}

func TestUsedByOnNode(t *testing.T) {
	e := newEnv(t, nil)
	e.svc.o.UsedBy = func(provider string) []string {
		return map[string][]string{acme: {"issues", "triage"}}[provider]
	}
	if got := e.get(acmeAddr).Fields["usedBy"]; !slices.Equal(got.([]string), []string{"issues", "triage"}) {
		t.Fatalf("acme usedBy %v", got)
	}
	if got := e.get("connection:github").Fields["usedBy"]; len(got.([]string)) != 0 {
		t.Fatalf("github usedBy %v", got)
	}
}

func TestProxyRefusesOtherPlugins(t *testing.T) {
	e := newEnv(t, storedGrant())
	u := newUpstream(t, e)
	other := "0b7e4d21-9c3a-4f6e-8d15-7a2c9e0f4b38"
	path := "/api/connections/" + acme + "/graphql"
	body := errorBody(t, e.proxy("POST", path, nil, http.Header{"X-Layer8-Actor": {"plugin:" + other}}), http.StatusForbidden)
	if body["error"] != "plugin "+other+" cannot use connection "+acme {
		t.Fatalf("body %v", body)
	}
	if u.hits.Load() != 0 {
		t.Fatal("forwarded for another plugin")
	}
	decodeEcho(t, e.proxy("POST", path, nil, http.Header{"X-Layer8-Actor": {"plugin:" + acme}}))
	decodeEcho(t, e.proxy("POST", path, nil, nil))
}
