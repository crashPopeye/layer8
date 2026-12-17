package sessions

import (
	"strings"
	"unicode"
	"unicode/utf16"
)

// Paste is a pasted span of a user message's text, in UTF-16 code units, which the app shows collapsed.
// Only the app cuts text with it, so the daemon never slices a string by these offsets.
type Paste struct {
	Start int `json:"start"`
	End   int `json:"end"`
}

// pastesArg is the JSON schema of the pastes argument of say and start-session.
const pastesArg = `"pastes":{"type":"array","items":{"type":"object","required":["start","end"],"properties":{"start":{"type":"integer"},"end":{"type":"integer"}}},` +
	`"description":"Pasted spans of text, in UTF-16 code units, shown collapsed in the transcript"}`

// checkPastes returns the pastes that are sorted, do not overlap and lie inside text.
// An end past the text is clamped to it first; a range left empty is dropped.
func checkPastes(text string, pastes []Paste) []Paste {
	n := len16(text)
	var ok []Paste
	at := 0
	for _, p := range pastes {
		p.End = min(p.End, n)
		if p.Start < at || p.Start >= p.End {
			continue
		}
		ok = append(ok, p)
		at = p.End
	}
	return ok
}

// shiftPastes moves pastes given in prompt to where they sit in text, which is prompt trimmed and
// maybe prefixed with "/<skill> ": by the UTF-16 length of the prefix, less the leading space trimmed.
func shiftPastes(prompt, text string, pastes []Paste) []Paste {
	lead := len16(prompt) - len16(strings.TrimLeftFunc(prompt, unicode.IsSpace))
	prefix := len16(text) - len16(strings.TrimSpace(prompt))
	d := prefix - lead
	var out []Paste
	for _, p := range pastes {
		out = append(out, Paste{Start: p.Start + d, End: p.End + d})
	}
	return out
}

// len16 is the length of s in UTF-16 code units, as JavaScript counts it.
func len16(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}
