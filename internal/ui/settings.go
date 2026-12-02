package ui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/crashPopeye/layer8/internal/tree"
)

// StatusBar is the ids of the segments shown on each side of the window's status bar, in order.
type StatusBar struct {
	Left  []string `json:"left"`
	Right []string `json:"right"`
}

// Settings are the user's preferences: Defaults for new sessions (harness, model, effort, permissionMode),
// Keys, the key bound to a window command when it differs from the built-in one, the StatusBar layout,
// the marketplace Sources, and the plugins Installed from them by name.
type Settings struct {
	Defaults  map[string]string    `json:"defaults,omitempty"`
	Keys      map[string]string    `json:"keys,omitempty"`
	StatusBar *StatusBar           `json:"statusBar,omitempty"`
	Sources   []string             `json:"sources,omitempty"`
	Installed map[string]Installed `json:"installed,omitempty"`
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
		{Name: "set-status-bar", Help: "Set the status bar segments shown on each side, in order; omit both sides to restore the default layout", When: when, Run: s.setStatusBar,
			Args: json.RawMessage(`{"type":"object","properties":{
				"left":{"type":"array","items":{"type":"string"}},"right":{"type":"array","items":{"type":"string"}}}}`)},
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

func (s *Service) setStatusBar(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Left, Right *[]string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	var bar *StatusBar
	if a.Left != nil || a.Right != nil {
		bar = &StatusBar{Left: orEmpty(a.Left), Right: orEmpty(a.Right)}
		seen := map[string]bool{}
		for _, id := range slices.Concat(bar.Left, bar.Right) {
			if id == "" {
				return tree.Result{}, errors.New("segment id is empty")
			}
			if seen[id] {
				return tree.Result{}, fmt.Errorf("segment %q is listed twice", id)
			}
			seen[id] = true
		}
	}
	err = s.update(func(st *state) error {
		st.Settings.StatusBar = bar
		return nil
	})
	return tree.Result{Message: "status bar updated"}, err
}

func orEmpty(ids *[]string) []string {
	if ids == nil {
		return []string{}
	}
	return *ids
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
