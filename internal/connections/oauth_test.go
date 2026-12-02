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

	"github.com/crashPopeye/layer8/internal/tree"
)

func (e *env) startFlow() url.Values {
	e.t.Helper()
	return e.startFlowOn(acmeAddr)
}

func (e *env) startFlowOn(addr tree.Addr) url.Values {
	e.t.Helper()
	if r := e.do(addr, "connect", user); !r.OK {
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
	return e.callbackOn(acme, query)
}

func (e *env) callbackOn(id, query string) (int, string) {
	e.t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /oauth/callback/{id}", e.svc.ServeCallback)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, httptest.NewRequest("GET", "/oauth/callback/"+id+"?"+query, nil))
	body, _ := io.ReadAll(w.Result().Body)
	return w.Code, string(body)
}

func TestConnectBuildsPKCEAuthorizeURL(t *testing.T) {
	e := newEnv(t, nil)
	q := e.startFlow()
	if !strings.HasPrefix(e.opened[0], "https://acme.test/oauth/authorize?") {
		t.Fatalf("opened %s", e.opened[0])
	}
	for k, want := range map[string]string{"client_id": "3f1c", "redirect_uri": "http://127.0.0.1:7979/oauth/callback/" + acme,
		"response_type": "code", "scope": "read,write", "code_challenge_method": "S256"} {
		if q.Get(k) != want {
			t.Errorf("%s = %q, want %q", k, q.Get(k), want)
		}
	}
	verifier := e.svc.find(acme).pending.verifier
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
	e.svc.find(acme).OAuth.ClientID = ""
	if r := e.do(acmeAddr, "connect", user); r.OK || r.Message != acme+": no client id configured" {
		t.Fatalf("connect: %+v", r)
	}
}

func TestCallbackConnects(t *testing.T) {
	e := newEnv(t, nil)
	q := e.startFlow()
	verifier := e.svc.find(acme).pending.verifier
	code, body := e.callback("code=9a8b7c&state=" + q.Get("state"))
	if code != http.StatusOK || !strings.Contains(body, "Connected to Acme. You can close this tab.") {
		t.Fatalf("callback %d: %s", code, body)
	}
	form := e.acme.forms[0]
	for k, want := range map[string]string{"grant_type": "authorization_code", "code": "9a8b7c", "client_id": "3f1c",
		"redirect_uri": "http://127.0.0.1:7979/oauth/callback/" + acme, "code_verifier": verifier} {
		if form.Get(k) != want {
			t.Errorf("token form %s = %q, want %q", k, form.Get(k), want)
		}
	}
	var g grant
	raw, _ := e.vault.Load(acme)
	json.Unmarshal(raw, &g)
	if g.Access != "acme_oauth_7c9" || g.Refresh != "acme_refresh_2d4" || g.Account != "" || !g.Expiry.Equal(e.now.Add(86399e9)) {
		t.Fatalf("saved grant %+v", g)
	}
	if n := e.get(acmeAddr); n.Fields["state"] != connected || n.Fields["account"] != "" {
		t.Fatalf("node %v", n.Fields)
	}
}

func TestCallbackOnlyCompletesItsOwnConnection(t *testing.T) {
	e := newEnv(t, nil)
	const other = "0b7e4d21-9c3a-4f6e-8d15-7a2c9e0f4b38"
	e.svc.Sync(t.Context(), []Provider{e.provider(acme), e.provider(other)})
	e.startFlow()
	stateB := e.startFlowOn("connection:" + other).Get("state")
	for _, id := range []string{acme, "ffffffff-0000-4000-8000-000000000000"} {
		if code, body := e.callbackOn(id, "code=9a8b7c&state="+stateB); code != http.StatusBadRequest || !strings.Contains(body, "Start again from layer8") {
			t.Fatalf("%s: %d %s", id, code, body)
		}
	}
	for _, addr := range []tree.Addr{acmeAddr, tree.Addr("connection:" + other)} {
		if n := e.get(addr); n.Fields["state"] != connecting {
			t.Fatalf("%s: state %v", addr, n.Fields["state"])
		}
	}
	if len(e.acme.forms) != 0 || len(e.vault.items) != 0 {
		t.Fatal("exchanged or stored")
	}
	if code, _ := e.callbackOn(other, "code=9a8b7c&state="+stateB); code != http.StatusOK {
		t.Fatalf("own callback: %d", code)
	}
	if _, err := e.vault.Load(other); err != nil {
		t.Fatalf("grant not saved under %s: %v", other, err)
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
		before := len(e.acme.forms)
		code, body := e.callback("code=9a8b7c&state=" + state)
		if code != http.StatusBadRequest || !strings.Contains(body, "Start again from layer8") {
			t.Errorf("%s: %d %s", name, code, body)
		}
		if len(e.acme.forms) != before || len(e.vault.items) != 0 {
			t.Errorf("%s: exchanged or stored", name)
		}
	}
}

func TestCallbackAccessDenied(t *testing.T) {
	e := newEnv(t, storedGrant())
	e.svc.find(acme).state = reconnect
	q := e.startFlow()
	code, body := e.callback("error=access_denied&state=" + q.Get("state"))
	if code != http.StatusBadRequest || !strings.Contains(body, "access_denied") {
		t.Fatalf("callback %d: %s", code, body)
	}
	if n := e.get(acmeAddr); n.Fields["state"] != reconnect {
		t.Fatalf("state %v, want reconnect", n.Fields["state"])
	}
	if len(e.acme.forms) != 0 {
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
	if n := e.get(acmeAddr); n.Fields["state"] != disconnected {
		t.Fatalf("state %v", n.Fields["state"])
	}
	if len(e.vault.items) != 0 {
		t.Fatal("stored despite failure")
	}
}
