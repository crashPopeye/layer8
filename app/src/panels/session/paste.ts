/** A pasted span of a sent message's text, in UTF-16 code units. */
export interface Paste {
  start: number;
  end: number;
}

/** A text paste collapses when it has more than maxLines lines or more than maxChars characters. */
export const maxLines = 10;
export const maxChars = 1000;

const lineCount = (text: string) => text.split("\n").length;

/** Whether a pasted text goes in as a label instead of as text. */
export function collapses(text: string): boolean {
  return lineCount(text) > maxLines || text.length > maxChars;
}

/** The label of paste n: `[Pasted text #n +M lines]`, or `[Pasted text #n +C chars]` for one line. */
export function label(n: number, text: string): string {
  const lines = lineCount(text);
  return `[Pasted text #${n} +${lines > 1 ? `${lines} lines` : `${text.length} chars`}]`;
}

/** A sent message cut into plain parts and pastes, numbered from 1 in order; ranges that are out of order, overlap or lie outside the text are left as plain text. */
export function segments(text: string, pastes?: Paste[]): ({ text: string } | { text: string; n: number })[] {
  const parts: ({ text: string } | { text: string; n: number })[] = [];
  let at = 0;
  let n = 0;
  for (const p of pastes ?? []) {
    if (!Number.isInteger(p?.start) || !Number.isInteger(p?.end) || p.start < at || p.start >= p.end || p.end > text.length) continue;
    if (p.start > at) parts.push({ text: text.slice(at, p.start) });
    parts.push({ text: text.slice(p.start, p.end), n: ++n });
    at = p.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** A collapsed paste held aside in the composer draft, shown in the text as its label. */
export interface Held {
  n: number;
  label: string;
  text: string;
}

type Span = { held: Held; start: number; end: number };

/** Where each held label sits in the draft, in text order. */
export function spans(text: string, held: Held[]): Span[] {
  return held
    .map((h) => ({ held: h, start: text.indexOf(h.label), end: 0 }))
    .filter((s) => s.start >= 0)
    .map((s) => ({ ...s, end: s.start + s.held.label.length }))
    .sort((a, b) => a.start - b.start);
}

/** A caret position moved out of any label, to the nearer edge. */
export function snap(text: string, held: Held[], at: number): number {
  const s = spans(text, held).find((s) => s.start < at && at < s.end);
  return !s ? at : at - s.start <= s.end - at ? s.start : s.end;
}

/** start..end grown to cover each label it cuts into; a bare caret inside a label moves to the nearer edge instead. */
function widen(text: string, held: Held[], start: number, end: number): [number, number] {
  if (start === end) {
    const at = snap(text, held, start);
    return [at, at];
  }
  for (const s of spans(text, held)) {
    if (s.start < end && s.end > start) {
      start = Math.min(start, s.start);
      end = Math.max(end, s.end);
    }
  }
  return [start, end];
}

/** Backspace or Delete over a selection or next to the caret, removing whole labels; null when no label is touched, so the key acts as usual. */
export function erase(
  text: string,
  held: Held[],
  start: number,
  end: number,
  key: "Backspace" | "Delete",
): { text: string; caret: number } | null {
  const all = spans(text, held);
  if (start !== end) return all.some((s) => s.start < end && s.end > start) ? replace(text, held, start, end, "") : null;
  const s = all.find((s) => (key === "Backspace" ? s.start < start && start <= s.end : s.start <= start && start < s.end));
  return s ? replace(text, held, s.start, s.end, "") : null;
}

/** The draft with start..end replaced by insert, widened to whole labels first. */
export function replace(text: string, held: Held[], start: number, end: number, insert: string): { text: string; caret: number } {
  const [s, e] = widen(text, held, start, end);
  return { text: text.slice(0, s) + insert + text.slice(e), caret: s + insert.length };
}

/** The selection start..end with each label replaced by its pasted text, for the clipboard. */
export function copyText(text: string, held: Held[], start: number, end: number): string {
  const [s, e] = widen(text, held, start, end);
  return expand(text.slice(s, e), held).text;
}

/** The message to send: each held label replaced by its text, and where those texts are. A label no longer in the draft is skipped; broken label text stays as typed. */
export function expand(text: string, held: Held[]): { text: string; pastes: Paste[] } {
  let out = "";
  let at = 0;
  const pastes: Paste[] = [];
  for (const s of spans(text, held)) {
    out += text.slice(at, s.start);
    if (s.held.text) pastes.push({ start: out.length, end: out.length + s.held.text.length });
    out += s.held.text;
    at = s.end;
  }
  return { text: out + text.slice(at), pastes };
}
