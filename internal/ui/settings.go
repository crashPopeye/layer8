package ui

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/crashPopeye/layer8/internal/tree"
)

// Settings are the user's preferences: Defaults for new sessions (harness, model, effort, permissionMode)
// and Keys, the key bound to a window command when it differs from the built-in one.
type Settings struct {
	Defaults map[string]string `json:"defaults,omitempty"`
	Keys     map[string]string `json:"keys,omitempty"`
}

func (s *Service) settingsActions() []tree.Action {
	when := on("settings")
	return []tree.Action{
		{Name: "set-defaults", Help: "Set what new sessions start with; an empty value means the harness default", When: when, Run: s.setDefaults,
			Args: json.RawMessage(`{"type":"object","properties":{
				"harness":{"type":"string"},"model":{"type":"string"},"effort":{"type":"string"},"permissionMode":{"type":"string"}}}`)},
		{Name: "bind", Help: "Bind a window command to a key such as ⌘⇧N; an empty key restores the built-in one", When: when, Run: s.bind,
			Args: json.RawMessage(`{"type":"object","required":["command","key"],"properties":{
				"command":{"type":"string","description":"Command id, such as new-task"},"key":{"type":"string"}}}`)},
	}
}

// Defaults returns what new sessions start with, from the user's settings.
func (s *Service) Defaults() map[string]string {
	st, _ := s.load()
	return st.Settings.Defaults
}

func (s *Service) setDefaults(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	patch, err := decode[map[string]string](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		st.Settings.Defaults = merge(st.Settings.Defaults, patch)
		return nil
	})
	return tree.Result{Message: "defaults updated"}, err
}

func (s *Service) bind(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Command, Key string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	if a.Command == "" {
		return tree.Result{}, errors.New("command is required")
	}
	err = s.update(func(st *state) error {
		st.Settings.Keys = merge(st.Settings.Keys, map[string]string{a.Command: a.Key})
		return nil
	})
	return tree.Result{Message: "bound " + a.Command}, err
}

// merge sets every key of patch in m, deleting those patched to an empty value.
func merge(m, patch map[string]string) map[string]string {
	if m == nil {
		m = map[string]string{}
	}
	for k, v := range patch {
		if v == "" {
			delete(m, k)
		} else {
			m[k] = v
		}
	}
	return m
}
