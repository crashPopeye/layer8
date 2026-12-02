package connections

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"os/exec"
	"strings"
)

var securityPath = "/usr/bin/security"

const keychainService = "dev.layer8.connections"

// Keychain is the Vault backed by the login keychain, one generic password per connection.
type Keychain struct{}

// Load returns the secret stored for name, or ErrNoSecret.
func (Keychain) Load(name string) ([]byte, error) {
	out, err := security(fmt.Sprintf("find-generic-password -s %s -a %s -w", keychainService, name))
	if err != nil {
		return nil, err
	}
	return base64.StdEncoding.DecodeString(strings.TrimSpace(out))
}

// Save stores secret for name, replacing any previous one.
func (Keychain) Save(name string, secret []byte) error {
	_, err := security(fmt.Sprintf("add-generic-password -U -s %s -a %s -l \"layer8 %s\" -w %s",
		keychainService, name, name, base64.StdEncoding.EncodeToString(secret)))
	return err
}

// Delete removes the secret stored for name, or returns ErrNoSecret.
func (Keychain) Delete(name string) error {
	_, err := security(fmt.Sprintf("delete-generic-password -s %s -a %s", keychainService, name))
	return err
}

func security(command string) (string, error) {
	cmd := exec.Command(securityPath, "-i")
	cmd.Stdin = strings.NewReader(command + "\n")
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if strings.Contains(msg, "could not be found") {
			return "", ErrNoSecret
		}
		return "", fmt.Errorf("keychain: %v: %s", err, msg)
	}
	return stdout.String(), nil
}
