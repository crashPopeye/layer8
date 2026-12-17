package sessions

import (
	"slices"
	"strings"
	"testing"
)

func TestCheckPastes(t *testing.T) {
	text := strings.Repeat("x", 20)
	for _, c := range []struct {
		name         string
		text         string
		pastes, want []Paste
	}{
		{"none", text, nil, nil},
		{"valid kept", text, []Paste{{0, 5}, {5, 10}, {12, 20}}, []Paste{{0, 5}, {5, 10}, {12, 20}}},
		{"out of order dropped", text, []Paste{{10, 15}, {0, 5}}, []Paste{{10, 15}}},
		{"overlap dropped", text, []Paste{{0, 8}, {6, 12}, {12, 14}}, []Paste{{0, 8}, {12, 14}}},
		{"negative dropped", text, []Paste{{-2, 3}, {4, 6}}, []Paste{{4, 6}}},
		{"empty or reversed dropped", text, []Paste{{3, 3}, {6, 4}, {7, 9}}, []Paste{{7, 9}}},
		{"past the end dropped", text, []Paste{{20, 25}, {30, 40}}, nil},
		{"end past the text clamped", text, []Paste{{15, 99}}, []Paste{{15, 20}}},
		// "a😀b" is 4 UTF-16 units: the emoji counts 2.
		{"utf-16 units", "a😀b", []Paste{{1, 3}, {3, 4}}, []Paste{{1, 3}, {3, 4}}},
		{"utf-16 clamp", "a😀b", []Paste{{1, 6}}, []Paste{{1, 4}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := checkPastes(c.text, c.pastes); !slices.Equal(got, c.want) {
				t.Fatalf("checkPastes = %v, want %v", got, c.want)
			}
		})
	}
}

func TestShiftPastes(t *testing.T) {
	for _, c := range []struct {
		name, prompt, skill string
		pastes, want        []Paste
	}{
		{"no skill", "look: PASTE", "", []Paste{{6, 11}}, []Paste{{6, 11}}},
		{"skill prefix", "PASTE thanks", "layer8:plan", []Paste{{0, 5}}, []Paste{{13, 18}}},
		{"leading spaces", "  \nPASTE", "", []Paste{{3, 8}}, []Paste{{0, 5}}},
		{"both", " PASTE", "layer8:plan", []Paste{{1, 6}}, []Paste{{13, 18}}},
		{"emoji before the paste", "😀 PASTE", "x", []Paste{{3, 8}}, []Paste{{6, 11}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			// Built as startSession builds the stored text.
			text := strings.TrimSpace(c.prompt)
			if c.skill != "" {
				text = strings.TrimSpace("/" + c.skill + " " + text)
			}
			got := checkPastes(text, shiftPastes(c.prompt, text, c.pastes))
			if !slices.Equal(got, c.want) {
				t.Fatalf("shiftPastes = %v, want %v", got, c.want)
			}
			for _, p := range got {
				if s := slice16(text, p); s != "PASTE" {
					t.Fatalf("range %v points at %q in %q", p, s, text)
				}
			}
		})
	}
}

func TestShiftPastesDropsWhatTheTrimCut(t *testing.T) {
	prompt := "PASTE  "
	text := strings.TrimSpace(prompt)
	if got := checkPastes(text, shiftPastes(prompt, text, []Paste{{0, 7}})); !slices.Equal(got, []Paste{{0, 5}}) {
		t.Fatalf("trailing space = %v", got)
	}
	prompt = "  PASTE"
	text = strings.TrimSpace(prompt)
	if got := checkPastes(text, shiftPastes(prompt, text, []Paste{{0, 7}})); got != nil {
		t.Fatalf("a paste that starts in the trimmed space = %v, want dropped", got)
	}
}

// slice16 cuts s at a range in UTF-16 units, as the app does.
func slice16(s string, p Paste) string {
	var b strings.Builder
	at := 0
	for _, r := range s {
		if at >= p.Start && at < p.End {
			b.WriteRune(r)
		}
		at += len16(string(r))
	}
	return b.String()
}
