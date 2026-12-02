// Package shortcuts provides the shortcuts pinned to a single task or session.
package shortcuts

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/tree"
)

// Shortcut opens a URL, a dock panel, or both.
type Shortcut struct {
	Label string `json:"label"`
	URL   string `json:"url,omitempty"`
	Panel string `json:"panel,omitempty"`
}

// Actions returns add-shortcut and remove-shortcut, valid where when holds, for the rows of table whose column equals the node's field.
func Actions(db *sql.DB, table, column, field string, when func(tree.Node) bool) []tree.Action {
	p := pins{db: db, table: table, column: column, field: field}
	return []tree.Action{
		{Name: "add-shortcut", Help: "Pin a shortcut that opens a URL or a dock panel; it replaces one with the same label", When: when, Run: p.add,
			Args: json.RawMessage(`{"type":"object","required":["label"],"properties":{
				"label":{"type":"string","minLength":1},
				"url":{"type":"string"},
				"panel":{"type":"string","description":"Dock panel id, such as pr"}}}`)},
		{Name: "remove-shortcut", Help: "Remove the pinned shortcut with this label", Run: p.remove,
			When: func(n tree.Node) bool { return when(n) && len(n.Fields["shortcuts"].([]Shortcut)) > 0 },
			Args: json.RawMessage(`{"type":"object","required":["label"],"properties":{"label":{"type":"string"}}}`)},
	}
}

// Parse decodes a stored list, treating anything unreadable as empty.
func Parse(stored string) []Shortcut {
	list := []Shortcut{}
	json.Unmarshal([]byte(stored), &list)
	return list
}

type pins struct {
	db                   *sql.DB
	table, column, field string
}

func (p pins) add(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var s Shortcut
	json.Unmarshal(args, &s)
	s.Label = strings.TrimSpace(s.Label)
	if s.Label == "" {
		return tree.Result{}, errors.New("label is empty")
	}
	if s.URL == "" && s.Panel == "" {
		return tree.Result{}, errors.New("a shortcut needs a url or a panel")
	}
	list := slices.DeleteFunc(n.Fields["shortcuts"].([]Shortcut), func(o Shortcut) bool { return o.Label == s.Label })
	return tree.Result{Message: fmt.Sprintf("%s has shortcut %q", n.Addr, s.Label)}, p.save(ctx, n, append(list, s))
}

func (p pins) remove(ctx context.Context, n tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	var a struct{ Label string }
	json.Unmarshal(args, &a)
	list := n.Fields["shortcuts"].([]Shortcut)
	kept := slices.DeleteFunc(slices.Clone(list), func(o Shortcut) bool { return o.Label == a.Label })
	if len(kept) == len(list) {
		return tree.Result{}, fmt.Errorf("%s has no shortcut %q", n.Addr, a.Label)
	}
	return tree.Result{Message: fmt.Sprintf("%s no longer has shortcut %q", n.Addr, a.Label)}, p.save(ctx, n, kept)
}

func (p pins) save(ctx context.Context, n tree.Node, list []Shortcut) error {
	raw, _ := json.Marshal(list)
	_, err := p.db.ExecContext(ctx, `UPDATE `+p.table+` SET shortcuts = ? WHERE `+p.column+` = ?`, string(raw), n.Fields[p.field])
	return err
}
