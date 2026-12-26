package ui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/tree"
)

// StatusBar is the ids of the segments shown on each side of the window's status bar, in order.
type StatusBar struct {
	Left  []string `json:"left"`
	Right []string `json:"right"`
}

// Settings are the user's preferences: Defaults for new sessions (harness, model, effort, permissionMode),
// Keys, the key bound to a window command when it differs from the built-in one, the StatusBar layout,
// the task Shortcuts rules, the ordered task Stages, the turn Sound, whether the VimKeys (j, k, h, l, gg, G, ⌃d,
// ⌃u, ⏎ outside text fields) are on, whether the VimEditor (vim mode in the message box) is on, whether the
// LabelMode (labels that press and copy things from the keyboard) is on, the ids of the PinnedPanels in the sidebar
// menu, in order, the marketplace Sources, and the plugins Installed from them by id.
type Settings struct {
	Defaults     map[string]string    `json:"defaults,omitempty"`
	Keys         map[string]string    `json:"keys,omitempty"`
	StatusBar    *StatusBar           `json:"statusBar,omitempty"`
	Shortcuts    *[]Shortcut          `json:"shortcuts,omitempty"`
	Stages       *[]string            `json:"stages,omitempty"`
	Sound        *Sound               `json:"sound,omitempty"`
	VimKeys      *bool                `json:"vimKeys,omitempty"`
	VimEditor    bool                 `json:"vimEditor,omitempty"`
	LabelMode    bool                 `json:"labelMode,omitempty"`
	PinnedPanels []string             `json:"pinnedPanels,omitempty"`
	Sources      []string             `json:"sources,omitempty"`
	Installed    map[string]Installed `json:"installed,omitempty"`
}

// vimKeys says whether the vim-style keys are on; they are until the user turns them off.
func (st Settings) vimKeys() bool {
	return st.VimKeys == nil || *st.VimKeys
}

// Shortcut is a rule that shows a shortcut on every task or session whose fields match When.
type Shortcut struct {
	Label string `json:"label"`
	On    string `json:"on"`
	When  string `json:"when,omitempty"`
	URL   string `json:"url,omitempty"`
	Panel string `json:"panel,omitempty"`
}

// DefaultShortcuts are the rules used until the user sets their own.
var DefaultShortcuts = []Shortcut{
	{Label: "{link.label}", On: "task", When: "link", URL: "{link.url}"},
}

func (st Settings) shortcuts() []Shortcut {
	if st.Shortcuts == nil {
		return DefaultShortcuts
	}
	return *st.Shortcuts
}

// DefaultStages are the task statuses used until the user sets their own.
// Sound is the noise played when a session finishes its turn and waits for the user.
type Sound struct {
	On   bool   `json:"on"`
	Name string `json:"name"`
}

var DefaultSound = Sound{On: true, Name: "chime"}

func (st Settings) sound() Sound {
	if st.Sound == nil {
		return DefaultSound
	}
	return *st.Sound
}

var DefaultStages = []string{"Todo", "In progress", "In review", "Done"}

func (st Settings) stages() []string {
	if st.Stages == nil {
		return DefaultStages
	}
	return *st.Stages
}

func (s *Service) settingsActions() []tree.Action {
	when := on("settings")
	return []tree.Action{
		{Name: "set-defaults", Help: "Set what new sessions start with; an empty value means the harness default", When: when, Run: s.setDefaults,
			Args: json.RawMessage(`{"type":"object","properties":{
				"harness":{"type":"string"},"model":{"type":"string"},"effort":{"type":"string"},"permissionMode":{"type":"string"},
				"autopilot":{"type":"string","enum":["","true","false"],"description":"Whether the pre-armed workflow of a new task runs on autopilot"}}}`)},
		{Name: "bind", Help: "Bind a window command to a key such as ⌘⇧N; an empty key restores the built-in one", When: when, Run: s.bind,
			Args: json.RawMessage(`{"type":"object","required":["command","key"],"properties":{
				"command":{"type":"string","description":"Command id, such as new-task"},"key":{"type":"string"}}}`)},
		{Name: "set-status-bar", Help: "Set the status bar segments shown on each side, in order; omit both sides to restore the default layout", When: when, Run: s.setStatusBar,
			Args: json.RawMessage(`{"type":"object","properties":{
				"left":{"type":"array","items":{"type":"string"}},"right":{"type":"array","items":{"type":"string"}}}}`)},
		{Name: "set-shortcuts", Help: "Set the shortcut rules shown on tasks and sessions; omit shortcuts to restore the defaults", When: when, Run: s.setShortcuts,
			Args: json.RawMessage(`{"type":"object","properties":{"shortcuts":{"type":"array","items":{"type":"object","required":["label","on"],"properties":{
				"label":{"type":"string","description":"May use {field.path} templates"},
				"on":{"enum":["task","session"]},
				"when":{"type":"string","description":"field.path to be non-empty, or field.path~text to contain text"},
				"url":{"type":"string","description":"Template such as {link.url}"},
				"panel":{"type":"string","description":"Dock panel id, such as pr"}}}}}}`)},
		{Name: "set-stages", Help: "Set the ordered list of task statuses; omit stages to restore the default", When: when, Run: s.setStages,
			Args: json.RawMessage(`{"type":"object","properties":{"stages":{"type":"array","items":{"type":"string"}}}}`)},
		{Name: "set-sound", Help: "Turn the sound played when a session finishes its turn on or off, or pick another one", When: when, Run: s.setSound,
			Args: json.RawMessage(`{"type":"object","properties":{"on":{"type":"boolean"},"name":{"enum":["chime","ding","pop","bell"]}}}`)},
		{Name: "set-vim-keys", Help: "Turn the vim-style keys (j, k, h, l, gg, G, ⌃d, ⌃u, ⏎ outside text fields) on or off", When: when, Run: s.setVimKeys,
			Args: json.RawMessage(`{"type":"object","required":["on"],"properties":{"on":{"type":"boolean"}}}`)},
		{Name: "set-vim-editor", Help: "Turn vim mode in the message box on or off", When: when, Run: s.setVimEditor,
			Args: json.RawMessage(`{"type":"object","required":["on"],"properties":{"on":{"type":"boolean"}}}`)},
		{Name: "set-label-mode", Help: "Turn the keyboard labels (⌘;, and f or y outside text fields) that press things and copy from the chat on or off", When: when, Run: s.setLabelMode,
			Args: json.RawMessage(`{"type":"object","required":["on"],"properties":{"on":{"type":"boolean"}}}`)},
		{Name: "pin-panel", Help: "Pin a panel to the menu at the top of the sidebar, or unpin it", When: when, Run: s.pinPanel,
			Args: json.RawMessage(`{"type":"object","required":["panel","on"],"properties":{
				"panel":{"type":"string","minLength":1,"description":"Panel id, such as pr"},"on":{"type":"boolean"}}}`)},
	}
}

// Stages returns the user's ordered task statuses.
func (s *Service) Stages() []string {
	st, _ := s.load()
	return st.Settings.stages()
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

func (s *Service) setShortcuts(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Shortcuts *[]Shortcut }](args)
	if err != nil {
		return tree.Result{}, err
	}
	if a.Shortcuts != nil {
		for _, r := range *a.Shortcuts {
			if r.Label == "" {
				return tree.Result{}, errors.New("shortcut label is empty")
			}
			if r.URL == "" && r.Panel == "" {
				return tree.Result{}, fmt.Errorf("shortcut %q needs a url or a panel", r.Label)
			}
		}
	}
	err = s.update(func(st *state) error {
		st.Settings.Shortcuts = a.Shortcuts
		return nil
	})
	return tree.Result{Message: "shortcuts updated"}, err
}

func (s *Service) setStages(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Stages *[]string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	if a.Stages != nil {
		if len(*a.Stages) == 0 {
			return tree.Result{}, errors.New("the status list is empty")
		}
		for i, name := range *a.Stages {
			name = strings.TrimSpace(name)
			if name == "" {
				return tree.Result{}, fmt.Errorf("status %d is blank", i+1)
			}
			if slices.Contains((*a.Stages)[:i], name) {
				return tree.Result{}, fmt.Errorf("status %q is listed twice", name)
			}
			(*a.Stages)[i] = name
		}
	}
	err = s.update(func(st *state) error {
		st.Settings.Stages = a.Stages
		return nil
	})
	return tree.Result{Message: "task statuses updated"}, err
}

func (s *Service) setSound(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct {
		On   *bool
		Name *string
	}](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		sound := st.Settings.sound()
		if a.On != nil {
			sound.On = *a.On
		}
		if a.Name != nil {
			sound.Name = *a.Name
		}
		st.Settings.Sound = &sound
		return nil
	})
	return tree.Result{Message: "sound updated"}, err
}

func (s *Service) setVimKeys(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ On bool }](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		st.Settings.VimKeys = &a.On
		return nil
	})
	if a.On {
		return tree.Result{Message: "vim keys turned on"}, err
	}
	return tree.Result{Message: "vim keys turned off"}, err
}

func (s *Service) setVimEditor(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ On bool }](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		st.Settings.VimEditor = a.On
		return nil
	})
	if a.On {
		return tree.Result{Message: "vim mode in the message box turned on"}, err
	}
	return tree.Result{Message: "vim mode in the message box turned off"}, err
}

func (s *Service) setLabelMode(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ On bool }](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		st.Settings.LabelMode = a.On
		return nil
	})
	if a.On {
		return tree.Result{Message: "keyboard labels turned on"}, err
	}
	return tree.Result{Message: "keyboard labels turned off"}, err
}

func (s *Service) pinPanel(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct {
		Panel string
		On    bool
	}](args)
	if err != nil {
		return tree.Result{}, err
	}
	if a.Panel == "" {
		return tree.Result{}, errors.New("panel is required")
	}
	err = s.update(func(st *state) error {
		pins := st.Settings.PinnedPanels
		switch {
		case !a.On:
			pins = slices.DeleteFunc(pins, func(id string) bool { return id == a.Panel })
		case !slices.Contains(pins, a.Panel):
			pins = append(pins, a.Panel)
		}
		st.Settings.PinnedPanels = pins
		return nil
	})
	if a.On {
		return tree.Result{Message: "pinned " + a.Panel}, err
	}
	return tree.Result{Message: "unpinned " + a.Panel}, err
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
