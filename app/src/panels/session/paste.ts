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
