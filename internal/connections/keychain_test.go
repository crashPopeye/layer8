package connections

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

type fakeSecurity struct{ dir string }

func newFakeSecurity(t *testing.T, stdout, stderr string, exit int) fakeSecurity {
	t.Helper()
	f := fakeSecurity{dir: t.TempDir()}
	os.WriteFile(filepath.Join(f.dir, "stdout"), []byte(stdout), 0o600)
	os.WriteFile(filepath.Join(f.dir, "stderr"), []byte(stderr), 0o600)
	script := "#!/bin/sh\necho \"$@\" > " + f.dir + "/argv\ncat > " + f.dir + "/stdin\ncat " + f.dir + "/stdout\ncat " + f.dir + "/stderr >&2\nexit " + strconv.Itoa(exit) + "\n"
	path := filepath.Join(f.dir, "security")
	if err := os.WriteFile(path, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	old := securityPath
	securityPath = path
	t.Cleanup(func() { securityPath = old })
	return f
}

func (f fakeSecurity) read(name string) string {
	b, _ := os.ReadFile(filepath.Join(f.dir, name))
	return strings.TrimSpace(string(b))
}

func TestKeychainSaveSendsBase64OnStdin(t *testing.T) {
	f := newFakeSecurity(t, "", "", 0)
	if err := (Keychain{}).Save("linear", []byte(`{"access":"lin_oauth_7c9"}`)); err != nil {
		t.Fatal(err)
	}
	want := `add-generic-password -U -s dev.layer8.connections -a linear -l "layer8 linear" -w eyJhY2Nlc3MiOiJsaW5fb2F1dGhfN2M5In0=`
	if got := f.read("stdin"); got != want {
		t.Fatalf("stdin %q, want %q", got, want)
	}
	if argv := f.read("argv"); argv != "-i" {
		t.Fatalf("argv %q, want only -i", argv)
	}
}

func TestKeychainLoadDecodes(t *testing.T) {
	f := newFakeSecurity(t, "eyJhY2Nlc3MiOiJsaW5fb2F1dGhfN2M5In0=\n", "", 0)
	got, err := (Keychain{}).Load("linear")
	if err != nil || string(got) != `{"access":"lin_oauth_7c9"}` {
		t.Fatalf("load %q %v", got, err)
	}
	if cmd := f.read("stdin"); cmd != "find-generic-password -s dev.layer8.connections -a linear -w" {
		t.Fatalf("stdin %q", cmd)
	}
}

func TestKeychainDelete(t *testing.T) {
	f := newFakeSecurity(t, "", "password has been deleted.\n", 0)
	if err := (Keychain{}).Delete("linear"); err != nil {
		t.Fatal(err)
	}
	if cmd := f.read("stdin"); cmd != "delete-generic-password -s dev.layer8.connections -a linear" {
		t.Fatalf("stdin %q", cmd)
	}
}

func TestKeychainNotFound(t *testing.T) {
	newFakeSecurity(t, "", "security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n", 44)
	if _, err := (Keychain{}).Load("linear"); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("load err %v", err)
	}
	if err := (Keychain{}).Delete("linear"); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("delete err %v", err)
	}
}

func TestKeychainFailureCarriesStderr(t *testing.T) {
	newFakeSecurity(t, "", "security: SecKeychainItemCreateFromContent: User interaction is not allowed.\n", 51)
	err := (Keychain{}).Save("linear", []byte("x"))
	if err == nil || !strings.Contains(err.Error(), "User interaction is not allowed") {
		t.Fatalf("err %v", err)
	}
}

func TestRealKeychainRoundTrip(t *testing.T) {
	if os.Getenv("LAYER8_KEYCHAIN_TEST") != "1" {
		t.Skip("set LAYER8_KEYCHAIN_TEST=1 to use the login keychain")
	}
	k, name := Keychain{}, "layer8-test"
	t.Cleanup(func() { k.Delete(name) })
	if err := k.Save(name, []byte(`{"access":"a b\"c"}`)); err != nil {
		t.Fatal(err)
	}
	got, err := k.Load(name)
	if err != nil || string(got) != `{"access":"a b\"c"}` {
		t.Fatalf("load %q %v", got, err)
	}
	if err := k.Delete(name); err != nil {
		t.Fatal(err)
	}
	if _, err := k.Load(name); !errors.Is(err, ErrNoSecret) {
		t.Fatalf("after delete: %v", err)
	}
}
