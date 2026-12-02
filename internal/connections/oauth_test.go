package connections

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func (e *env) startFlow() url.Values {
	e.t.Helper()
	if r := e.do("connection:linear", "connect", user); !r.OK {
		e.t.Fatalf("connect: %+v", r)
	}
	u, err := url.Parse(e.opened[len(e.opened)-1])
	if err != nil {
		e.t.Fatal(err)
	}
	return u.Query()
}

func (e *env) callback(query string) (int, string) {
	e.t.Helper()
	w := httptest.NewRecorder()
	e.svc.ServeCallback(w, httptest.NewRequest("GET", "/oauth/callback?"+query, nil))
	body, _ := io.ReadAll(w.Result().Body)
	return w.Code, string(body)
}

func TestConnectBuildsPKCEAuthorizeURL(t *testing.T) {
	e := newEnv(t, nil)
	q := e.startFlow()
	if !strings.HasPrefix(e.opened[0], "https://linear.app/oauth/authorize?") {
		t.Fatalf("opened %s", e.opened[0])
	}
	for k, want := range map[string]string{"client_id": "3f1c", "redirect_uri": "http://127.0.0.1:7979/oauth/callback",
		"response_type": "code", "scope": "read,write", "code_challenge_method": "S256"} {
		if q.Get(k) != want {
			t.Errorf("%s = %q, want %q", k, q.Get(k), want)
		}
	}
	verifier := e.svc.find("linear").pending.verifier
	sum := sha256.Sum256([]byte(verifier))
	if q.Get("code_challenge") != base64.RawURLEncoding.EncodeToString(sum[:]) {
		t.Fatal("code_challenge is not the S256 of the verifier")
	}
	if len(q.Get("state")) != 43 || len(verifier) != 43 {
		t.Fatalf("state %q verifier %q are not 32 random bytes", q.Get("state"), verifier)
	}
}

func TestConnectWithoutClientID(t *testing.T) {
	e := newEnv(t, nil)
	e.svc.find("linear").OAuth.ClientID = ""
	if r := e.do("connection:linear", "connect", user); r.OK || r.Message != "linear: no client id configured" {
		t.Fatalf("connect: %+v", r)
	}
}

func TestCallbackConnects(t *testing.T) {
	e := newEnv(t, nil)
	q := e.startFlow()
	verifier := e.svc.find("linear").pending.verifier
	code, body := e.callback("code=9a8b7c&state=" + q.Get("state"))
	if code != http.StatusOK || !strings.Contains(body, "Connected to Linear as alex@scoreplay.io. You can close this tab.") {
		t.Fatalf("callback %d: %s", code, body)
	}
	form := e.linear.forms[0]
	for k, want := range map[string]string{"grant_type": "authorization_code", "code": "9a8b7c", "client_id": "3f1c",
		"redirect_uri": "http://127.0.0.1:7979/oauth/callback", "code_verifier": verifier} {
		if form.Get(k) != want {
			t.Errorf("token form %s = %q, want %q", k, form.Get(k), want)
		}
	}
	var g grant
	raw, _ := e.vault.Load("linear")
	json.Unmarshal(raw, &g)
	if g.Access != "lin_oauth_7c9" || g.Refresh != "lin_refresh_2d4" || g.Account != "alex@scoreplay.io" || !g.Expiry.Equal(e.now.Add(86399e9)) {
		t.Fatalf("saved grant %+v", g)
	}
	if n := e.get("connection:linear"); n.Fields["state"] != connected || n.Fields["account"] != "alex@scoreplay.io" {
		t.Fatalf("node %v", n.Fields)
	}
}

func TestCallbackRejectsBadState(t *testing.T) {
	cases := map[string]func(e *env, state string) string{
		"wrong":   func(e *env, state string) string { return "bogus" },
		"missing": func(e *env, state string) string { return "" },
		"expired": func(e *env, state string) string { e.now = e.now.Add(flowTTL); return state },
		"replayed": func(e *env, state string) string {
			e.callback("code=9a8b7c&state=" + state)
			e.vault.items = map[string][]byte{}
			return state
		},
	}
	for name, setup := range cases {
		e := newEnv(t, nil)
		state := setup(e, e.startFlow().Get("state"))
		before := len(e.linear.forms)
		code, body := e.callback("code=9a8b7c&state=" + state)
		if code != http.StatusBadRequest || !strings.Contains(body, "Start again from layer8") {
			t.Errorf("%s: %d %s", name, code, body)
		}
		if len(e.linear.forms) != before || len(e.vault.items) != 0 {
			t.Errorf("%s: exchanged or stored", name)
		}
	}
}

func TestCallbackAccessDenied(t *testing.T) {
	e := newEnv(t, storedGrant())
	e.svc.find("linear").state = reconnect
	q := e.startFlow()
	code, body := e.callback("error=access_denied&state=" + q.Get("state"))
	if code != http.StatusBadRequest || !strings.Contains(body, "access_denied") {
		t.Fatalf("callback %d: %s", code, body)
	}
	if n := e.get("connection:linear"); n.Fields["state"] != reconnect {
		t.Fatalf("state %v, want reconnect", n.Fields["state"])
	}
	if len(e.linear.forms) != 0 {
		t.Fatal("exchanged a refused code")
	}
}

func TestCallbackSaveFailure(t *testing.T) {
	e := newEnv(t, nil)
	e.vault.saveErr = errors.New("keychain: locked")
	q := e.startFlow()
	code, body := e.callback("code=9a8b7c&state=" + q.Get("state"))
	if code != http.StatusBadRequest || !strings.Contains(body, "keychain: locked") {
		t.Fatalf("callback %d: %s", code, body)
	}
	if n := e.get("connection:linear"); n.Fields["state"] != disconnected {
		t.Fatalf("state %v", n.Fields["state"])
	}
	if len(e.vault.items) != 0 {
		t.Fatal("stored despite failure")
	}
}
