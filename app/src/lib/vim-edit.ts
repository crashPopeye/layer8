/** The mode of the message box. */
export type Mode = "insert" | "normal" | "visual" | "visual-line";

/** The text of the box, the caret, and in visual modes the other end of the selection. */
export interface Buffer {
  text: string;
  caret: number;
  anchor?: number;
}

/** What y, d, c and x keep for p and P: the text, and whether it is whole lines. */
export interface Register {
  text: string;
  linewise: boolean;
}

/** The last f, F, t or T, for ; and ,. */
export interface Find {
  key: "f" | "F" | "t" | "T";
  ch: string;
}

/** A change that . runs again. */
export interface Change {
  /** The command without its count, such as "daw" or "x". */
  keys: string;
  count?: number;
  /** What was typed before Esc, for a command that goes to insert mode. */
  insert?: string;
  /** The size of the selection, for a command of a visual mode: lines when linewise, else characters. inLine: it had no newline, so . stays in the line too. */
  span?: { linewise: boolean; size: number; inLine: boolean };
}

/** What the engine keeps between keys. */
export interface EditorState {
  mode: Mode;
  /** Keys typed so far of a command that is not complete, such as "2d" or "g". */
  pending: string;
  register: Register;
  undo: Buffer[];
  redo: Buffer[];
  /** The buffer when insert mode began, so one insert is one undo step. */
  insertStart?: Buffer;
  /** The column j and k aim for across short lines; Infinity after $. */
  column?: number;
  /** The last f, F, t or T, for ; and , */
  find?: Find;
  last?: Change;
  /** A change still in insert mode, and the buffer just after its command. */
  recording?: { change: Change; from: Buffer };
}

/** The state of a box that just took the focus: insert mode, nothing pending, an empty register and history. */
export function initial(): EditorState {
  return { mode: "insert", pending: "", register: { text: "", linewise: false }, undo: [], redo: [] };
}

/** The state after the box takes the focus again: insert mode, nothing pending; the register, the history and the change . repeats stay. */
export function refocus(state: EditorState, buffer: Buffer): EditorState {
  return { ...state, mode: "insert", pending: "", insertStart: { text: buffer.text, caret: buffer.caret }, column: undefined, recording: undefined };
}

/** What a key did. */
export interface Press {
  buffer: Buffer;
  state: EditorState;
  /** The engine used the key: the composer must prevent its default and run nothing else. */
  handled: boolean;
  /** Esc in normal mode: leave the box. */
  leave?: boolean;
  /** ⏎ in normal mode: send. */
  send?: boolean;
}

/** Where a move goes, whether an operator takes whole lines, whether it takes the character at `to`, and the column j and k aim for next. */
export interface Motion {
  to: number;
  linewise: boolean;
  inclusive: boolean;
  column?: number;
}

/** A range of text an operator or a visual mode takes: [start, end), whole lines when linewise (end is before the last newline). */
export interface Range {
  start: number;
  end: number;
  linewise: boolean;
}

type Op = "d" | "c" | "y" | ">" | "<";
type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

const arrows: Record<string, string> = { ArrowLeft: "h", ArrowRight: "l", ArrowDown: "j", ArrowUp: "k" };
const modifiers = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "Fn"]);
/** Whether keys are a whole move, such as "w", "gg" or "fx". */
const isMotion = (rest: string) => /^(?:[hljkwbeWBE0^$G;,%{}]|g[geE]|[fFtT].)$/s.test(rest);
/** The edit commands that are another command under a shorter name. */
const aliases: Record<string, string> = { s: "cl", S: "cc", X: "dh", Y: "yy", D: "d$", C: "c$" };

/** Whether a key is Esc, or ⌃[ which means the same in vim. */
export function isEsc(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): boolean {
  if (e.metaKey || e.altKey || e.shiftKey) return false;
  return e.ctrlKey ? e.key === "[" : e.key === "Escape";
}

const lineStart = (t: string, i: number) => (i <= 0 ? 0 : t.lastIndexOf("\n", i - 1) + 1);
const lineEnd = (t: string, i: number) => {
  const n = t.indexOf("\n", i);
  return n < 0 ? t.length : n;
};
/** The start of every line, in order. */
const starts = (t: string) => [0, ...[...t.matchAll(/\n/g)].map((m) => m.index! + 1)];
const lineIndex = (ls: number[], i: number) => {
  let k = 0;
  while (k + 1 < ls.length && ls[k + 1] <= i) k++;
  return k;
};
const firstNonBlank = (t: string, s: number) => {
  const e = lineEnd(t, s);
  let i = s;
  while (i < e && (t[i] === " " || t[i] === "\t")) i++;
  return i;
};
/** 0 for a blank, 1 for a word character, 2 for any other character. With big, for the WORD keys, every non-blank is 1. */
const cls = (ch: string, big = false) => (/\s/.test(ch) ? 0 : big || /[\p{L}\p{M}\p{N}_]/u.test(ch) ? 1 : 2);
const emptyLine = (t: string, i: number) => t[i] === "\n" && (i === 0 || t[i - 1] === "\n");

/** Keeps a normal-mode caret inside the text and off the newline that ends a line, except on an empty line. */
export function normalCaret(t: string, i: number): number {
  i = Math.max(0, Math.min(i, t.length));
  const s = lineStart(t, i);
  const e = lineEnd(t, i);
  return e > s && i >= e ? e - 1 : i;
}

function wordForward(t: string, i: number, big: boolean): number {
  const n = t.length;
  if (i >= n) return n;
  const start = i;
  const c = cls(t[i], big);
  if (c !== 0) while (i < n && cls(t[i], big) === c) i++;
  while (i < n && cls(t[i], big) === 0) {
    if (i > start && emptyLine(t, i)) return i;
    i++;
  }
  return i;
}

function wordEnd(t: string, i: number, big: boolean): number {
  const n = t.length;
  i++;
  while (i < n && cls(t[i], big) === 0) i++;
  if (i >= n) return Math.max(0, n - 1);
  const c = cls(t[i], big);
  while (i + 1 < n && cls(t[i + 1], big) === c) i++;
  return i;
}

function wordBack(t: string, i: number, big: boolean): number {
  i--;
  while (i > 0 && cls(t[i], big) === 0 && !emptyLine(t, i)) i--;
  if (i <= 0) return 0;
  if (emptyLine(t, i)) return i;
  const c = cls(t[i], big);
  while (i > 0 && cls(t[i - 1], big) === c) i--;
  return i;
}

/** The end of the word before i. An empty line is a word. */
function wordEndBack(t: string, i: number, big: boolean): number {
  const c = i < t.length ? cls(t[i], big) : 0;
  i--;
  if (c !== 0) while (i > 0 && cls(t[i], big) === c) i--;
  while (i > 0 && cls(t[i], big) === 0 && !emptyLine(t, i)) i--;
  return Math.max(0, i);
}

const opposite = { f: "F", F: "f", t: "T", T: "t" } as const;

/** Where a find goes in the line of caret, or null with fewer than n matches. again: a t or T repeated once skips the match next to the caret. */
function findMotion(t: string, caret: number, { key, ch }: Find, n: number, again: boolean): Motion | null {
  const forward = key === "f" || key === "t";
  const till = key === "t" || key === "T";
  const dir = forward ? 1 : -1;
  const lo = lineStart(t, caret);
  const hi = lineEnd(t, caret);
  let i = caret;
  if (again && till && n === 1 && t[i + dir] === ch) i += dir;
  for (let k = 0; k < n; k++) {
    do i += dir;
    while (i >= lo && i < hi && t[i] !== ch);
    if (i < lo || i >= hi) return null;
  }
  return { to: till ? i - dir : i, linewise: false, inclusive: forward };
}

/** Whether the line that starts at s has only blanks. */
const blankLine = (t: string, s: number) => firstNonBlank(t, s) === lineEnd(t, s);

/** The start of the count-th blank line after caret (dir 1) or before it (dir -1), past the blank lines around caret, or else the end or the start of the text. */
function paragraphMotion(t: string, caret: number, dir: 1 | -1, count: number): number {
  const ls = starts(t);
  const edge = dir > 0 ? ls.length - 1 : 0;
  let line = lineIndex(ls, caret);
  for (let k = 0; k < count; k++) {
    while (line !== edge && blankLine(t, ls[line])) line += dir;
    while (line !== edge && !blankLine(t, ls[line])) line += dir;
  }
  return line === edge && dir > 0 ? t.length : ls[line];
}

/** Where a move goes from caret, count times, or null when it cannot move (j on the last line). key is a whole move, such as "w", "gg" or "fx"; ; and , read find. gg and G take count as a line number. */
export function motion(t: string, caret: number, key: string, count?: number, column?: number, find?: Find): Motion | null {
  const n = count ?? 1;
  const repeat = (f: (t: string, i: number, big: boolean) => number, big: boolean) => {
    let i = caret;
    for (let k = 0; k < n; k++) i = f(t, i, big);
    return i;
  };
  if (/^[fFtT]./s.test(key)) return findMotion(t, caret, { key: key[0] as Find["key"], ch: key[1] }, n, false);
  switch (key) {
    case ";":
      return find ? findMotion(t, caret, find, n, true) : null;
    case ",":
      return find ? findMotion(t, caret, { key: opposite[find.key], ch: find.ch }, n, true) : null;
    case "%": {
      let i = caret;
      while (i < lineEnd(t, caret) && !/[()[\]{}]/.test(t[i])) i++;
      const pair = brackets.find((p) => p.includes(t[i] ?? "\n"));
      if (!pair) return null;
      const to = t[i] === pair[0] ? matching(t, i, pair[1], 1) : matching(t, i, pair[0], -1);
      return to < 0 ? null : { to, linewise: false, inclusive: true };
    }
    case "{":
    case "}":
      return { to: paragraphMotion(t, caret, key === "}" ? 1 : -1, n), linewise: false, inclusive: false };
    case "h":
      return { to: Math.max(lineStart(t, caret), caret - n), linewise: false, inclusive: false };
    case "l":
      return { to: Math.min(lineEnd(t, caret), caret + n), linewise: false, inclusive: false };
    case "0":
      return { to: lineStart(t, caret), linewise: false, inclusive: false };
    case "^":
      return { to: firstNonBlank(t, lineStart(t, caret)), linewise: false, inclusive: false };
    case "$": {
      let s = lineStart(t, caret);
      for (let k = 1; k < n && lineEnd(t, s) < t.length; k++) s = lineEnd(t, s) + 1;
      const e = lineEnd(t, s);
      return { to: Math.max(s, e - 1), linewise: false, inclusive: e > s, column: Infinity };
    }
    case "j":
    case "k": {
      const ls = starts(t);
      const line = lineIndex(ls, caret);
      const target = key === "j" ? Math.min(ls.length - 1, line + n) : Math.max(0, line - n);
      if (target === line) return null;
      const col = column ?? caret - ls[line];
      const s = ls[target];
      return { to: Math.min(s + col, Math.max(s, lineEnd(t, s) - 1)), linewise: true, inclusive: false, column: col };
    }
    case "gg":
    case "G": {
      const ls = starts(t);
      const target = count !== undefined ? Math.min(ls.length, count) - 1 : key === "gg" ? 0 : ls.length - 1;
      return { to: firstNonBlank(t, ls[target]), linewise: true, inclusive: false };
    }
    case "w":
    case "W":
      return { to: repeat(wordForward, key === "W"), linewise: false, inclusive: false };
    case "b":
    case "B":
      return { to: repeat(wordBack, key === "B"), linewise: false, inclusive: false };
    case "e":
    case "E":
      return { to: repeat(wordEnd, key === "E"), linewise: false, inclusive: true };
    case "ge":
    case "gE":
      return caret === 0 ? null : { to: repeat(wordEndBack, key === "gE"), linewise: false, inclusive: true };
  }
  return null;
}

/**
 * The items [start, end) of count runs around at, inside [lo, hi). A run is neighbours of one class; class 0 is blank.
 * around also takes the blanks after each run (from a blank: the run after it), or null when a blank has no run after it.
 */
function runs(classOf: (i: number) => number, lo: number, hi: number, at: number, around: boolean, count: number): [number, number] | null {
  const runEnd = (i: number) => {
    const c = classOf(i);
    while (i < hi && classOf(i) === c) i++;
    return i;
  };
  const fromBlank = classOf(at) === 0;
  let start = at;
  while (start > lo && classOf(start - 1) === classOf(at)) start--;
  let end = start;
  for (let k = 0; k < count && end < hi; k++) {
    const blank = classOf(end) === 0;
    const next = runEnd(end);
    if (around && fromBlank && blank && next >= hi) break;
    end = around && next < hi && (fromBlank ? blank : classOf(next) === 0) ? runEnd(next) : next;
  }
  return end > start ? [start, end] : null;
}

/** Where the blanks before i start, not before lo. */
const blanksBefore = (t: string, i: number, lo: number) => {
  while (i > lo && cls(t[i - 1]) === 0) i--;
  return i;
};

function wordObject(t: string, caret: number, around: boolean, big: boolean, count: number): Range | null {
  const lo = lineStart(t, caret);
  const hi = lineEnd(t, caret);
  if (lo === hi) return { start: lo, end: lo, linewise: false };
  const r = runs((i) => cls(t[i], big), lo, hi, Math.min(caret, hi - 1), around, count);
  if (!r) return null;
  let [start, end] = r;
  if (around && cls(t[start]) !== 0 && cls(t[end - 1]) !== 0) {
    // No blanks after the word: take those before it, but keep the indent of the line.
    const s = blanksBefore(t, start, lo);
    if (s > lo) start = s;
  }
  return { start, end, linewise: false };
}

function paragraphObject(t: string, caret: number, around: boolean, count: number): Range | null {
  const ls = starts(t);
  const classOf = (line: number) => (blankLine(t, ls[line]) ? 0 : 1);
  const r = runs(classOf, 0, ls.length, lineIndex(ls, caret), around, count);
  if (!r) return null;
  let [first, end] = r;
  if (around && classOf(first) !== 0 && classOf(end - 1) !== 0) while (first > 0 && classOf(first - 1) === 0) first--;
  return { start: ls[first], end: lineEnd(t, ls[end - 1]), linewise: true };
}

/** The pair of quotes around caret in its line, or else the next one. */
function quoteObject(t: string, caret: number, around: boolean, quote: string): Range | null {
  const lo = lineStart(t, caret);
  const hi = lineEnd(t, caret);
  let open = -1;
  for (let i = lo; i < hi; i++) {
    if (t[i] === "\\") i++;
    else if (t[i] !== quote) continue;
    else if (open < 0) open = i;
    else if (i < caret) open = -1;
    else {
      if (!around) return { start: open + 1, end: i, linewise: false };
      let end = i + 1;
      while (end < hi && cls(t[end]) === 0) end++;
      return { start: end > i + 1 ? open : blanksBefore(t, open, lo), end, linewise: false };
    }
  }
  return null;
}

/** The bracket that pairs with the one at i, looking forward (dir 1) or back (dir -1), or -1. */
function matching(t: string, i: number, other: string, dir: 1 | -1): number {
  const own = t[i];
  let depth = 0;
  for (; i >= 0 && i < t.length; i += dir) {
    if (t[i] === own) depth++;
    else if (t[i] === other && --depth === 0) return i;
  }
  return -1;
}

const brackets = ["()", "[]", "{}", "<>"];

function bracketObject(t: string, caret: number, around: boolean, [open, close]: string, count: number): Range | null {
  let s = caret;
  for (let k = 0; k < count; k++) {
    if (k > 0) s--;
    // Go back to the open bracket of the pair around s, over the pairs that close before it.
    if (k === 0 && t[s] === close) s = matching(t, s, open, -1);
    else while (s >= 0 && t[s] !== open) s = t[s] === close ? matching(t, s, open, -1) - 1 : s - 1;
    if (s < 0) return null;
  }
  const e = matching(t, s, close, 1);
  if (e < 0) return null;
  if (around) return { start: s, end: e + 1, linewise: false };
  const last = lineStart(t, e);
  if (t[s + 1] === "\n" && firstNonBlank(t, last) === e) {
    // The brackets are on lines of their own: take the lines between them, if any.
    return last > s + 2 ? { start: s + 2, end: last - 1, linewise: true } : { start: s + 1, end: s + 1, linewise: false };
  }
  return { start: s + 1, end: e, linewise: false };
}

/** The range of a text object such as "iw" or "a(" at caret, or null when there is none. count takes more words or paragraphs, or outer brackets. */
export function textObject(t: string, caret: number, key: string, count = 1): Range | null {
  const around = key[0] === "a";
  const name = key[1] === "b" ? "(" : key[1] === "B" ? "{" : key[1];
  if (name === "w" || name === "W") return wordObject(t, caret, around, name === "W", count);
  if (name === "p") return paragraphObject(t, caret, around, count);
  if (name === '"' || name === "'" || name === "`") return quoteObject(t, caret, around, name);
  const pair = brackets.find((p) => p.includes(name));
  return pair ? bracketObject(t, caret, around, pair, count) : null;
}

/** Pushes before on the undo history, as one step, and forgets what was undone. */
const step = (state: EditorState, before: Buffer): EditorState => ({ ...state, undo: [...state.undo, { text: before.text, caret: before.caret }], redo: [] });

/** Puts text and caret in the box in normal mode. A changed text is one undo step; the register stays. */
const edit = (buffer: Buffer, state: EditorState, text: string, caret: number): { buffer: Buffer; state: EditorState } => ({
  buffer: { text, caret: normalCaret(text, caret) },
  state: { ...(text === buffer.text ? state : step(state, buffer)), mode: "normal", column: undefined },
});

/** Adds (>) or removes (<) two spaces, times times, on each line from the one at start to the one at end. < also removes one tab; empty lines stay empty. */
function indent(op: ">" | "<", buffer: Buffer, state: EditorState, start: number, end: number, times: number): { buffer: Buffer; state: EditorState } {
  const t = buffer.text;
  const s = lineStart(t, start);
  const e = lineEnd(t, end);
  const shift = (line: string) => {
    if (op === ">") return line && "  ".repeat(times) + line;
    for (let k = 0; k < times; k++) line = line.replace(/^(?:\t| {1,2})/, "");
    return line;
  };
  const text = t.slice(0, s) + t.slice(s, e).split("\n").map(shift).join("\n") + t.slice(e);
  return edit(buffer, state, text, firstNonBlank(text, s));
}

/** Joins the line at caret with the next count - 1 lines, with one space where they meet unless a blank, an empty line or ")" makes it needless. */
function join(buffer: Buffer, state: EditorState, caret: number, count: number): { buffer: Buffer; state: EditorState } {
  let text = buffer.text;
  let at = caret;
  for (let k = 1; k < count; k++) {
    const le = lineEnd(text, at);
    if (le === text.length) break;
    const next = firstNonBlank(text, le + 1);
    const space = le > lineStart(text, le) && !/\s/.test(text[le - 1]) && next < lineEnd(text, next) && text[next] !== ")";
    text = text.slice(0, le) + (space ? " " : "") + text.slice(next);
    at = le;
  }
  return edit(buffer, state, text, at);
}

/** Changes the case of each character of s. A character whose other case has another length, such as ß, stays. */
const recase = (s: string, to: "u" | "U" | "~") =>
  [...s]
    .map((ch) => {
      const lower = ch.toLowerCase();
      const other = to === "u" || (to === "~" && ch !== lower) ? lower : ch.toUpperCase();
      return other.length === ch.length ? other : ch;
    })
    .join("");

/** Runs op on [start, end) of buffer: whole lines when linewise (end is the end of the last line, without its newline). > and < take each line the range touches. For the others an empty range changes nothing, except that c still goes to insert mode. */
export function apply(op: Op, buffer: Buffer, state: EditorState, start: number, end: number, linewise: boolean, yankCaret = start): { buffer: Buffer; state: EditorState } {
  if (op === ">" || op === "<") return indent(op, buffer, state, start, linewise ? end : Math.max(start, end - 1), 1);
  const t = buffer.text;
  const before = { text: t, caret: buffer.caret };
  const empty = start === end && !linewise;
  if (empty && op !== "c") return { buffer: before, state: { ...state, mode: "normal" } };
  const register = empty ? state.register : { text: t.slice(start, end), linewise };
  if (op === "y") return { buffer: { text: t, caret: normalCaret(t, yankCaret) }, state: { ...state, register, mode: "normal" } };
  if (op === "c") {
    const text = t.slice(0, start) + t.slice(end);
    return { buffer: { text, caret: start }, state: { ...state, register, mode: "insert", insertStart: before } };
  }
  let s = start;
  let e = end;
  if (linewise) {
    if (e < t.length) e++;
    else if (s > 0) s--;
  }
  const text = t.slice(0, s) + t.slice(e);
  const caret = linewise ? firstNonBlank(text, lineStart(text, Math.min(s, text.length))) : s;
  return { buffer: { text, caret: normalCaret(text, caret) }, state: { ...step(state, before), register, mode: "normal" } };
}

/** The range an operator takes with a move: [start, end) and whether it is whole lines. */
function operatorRange(op: Op, t: string, caret: number, key: string, count: number | undefined, column?: number, find?: Find): { start: number; end: number; linewise: boolean; to: number } | null {
  const big = key === "W";
  if (op === "c" && (key === "w" || big) && caret < t.length && cls(t[caret]) !== 0) {
    // cw on a word changes to its end, like ce.
    let to = caret;
    while (to + 1 < t.length && cls(t[to + 1], big) === cls(t[caret], big)) to++;
    for (let k = 1; k < (count ?? 1); k++) to = wordEnd(t, to, big);
    return { start: caret, end: to + 1, linewise: false, to };
  }
  const m = motion(t, caret, key, count, column, find);
  if (!m) return null;
  let start = Math.min(caret, m.to);
  let end = Math.max(caret, m.to);
  if (m.linewise) return { start: lineStart(t, start), end: lineEnd(t, end), linewise: true, to: m.to };
  // The newline of an empty line stays, as in dge from one.
  if (m.inclusive && t[end] !== "\n") end = Math.min(t.length, end + 1);
  if (key === "w" || big) {
    // A w that crosses the end of a line stops there, so dw on the last word keeps the newline.
    const nl = t.slice(start, end).lastIndexOf("\n");
    if (nl > 0) end = start + nl;
  }
  if ((key === "{" || key === "}") && end > start && end === lineStart(t, end)) {
    // The blank line a paragraph move stops at stays, and from the start of a line it takes whole lines.
    end--;
    const s = lineStart(t, start);
    if (start <= firstNonBlank(t, s)) return { start: s, end, linewise: true, to: m.to };
  }
  return { start, end, linewise: false, to: m.to };
}

/** Parses keys typed in normal mode: [count] [operator [count]] command. */
function parse(seq: string, visual: boolean) {
  const m = (visual ? /^([1-9]\d*)?()()(.*)$/s : /^([1-9]\d*)?([dcy<>])?([1-9]\d*)?(.*)$/s).exec(seq)!;
  const [, c1, op, c2, rest] = m;
  const count = c1 || c2 ? Number(c1 || 1) * Number(c2 || 1) : undefined;
  return { count, op: (op || "") as Op | "", rest };
}

/** Whether rest needs another key. After an operator and in visual mode, i and a start a text object; r waits except after an operator. */
const waits = (rest: string, op: boolean, visual: boolean) => /^[gfFtT]?$/.test(rest) || ((op || visual) && (rest === "i" || rest === "a")) || (!op && rest === "r");

/** The state once the keys are complete: nothing pending, and an f, F, t or T kept for ; and ,. */
const complete = (state: EditorState, rest: string): EditorState => ({
  ...state,
  pending: "",
  find: /^[fFtT].$/s.test(rest) ? { key: rest[0] as Find["key"], ch: rest[1] } : state.find,
});

function normal(seq: string, buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  const { count, op, rest } = parse(seq, false);
  if (waits(rest, op !== "", false)) return { buffer, state: { ...state, pending: seq } };
  if (!op && aliases[rest]) return normal((count ?? "") + aliases[rest], buffer, state);
  state = complete(state, rest);
  const t = buffer.text;
  const caret = buffer.caret;
  const n = count ?? 1;
  const keep = { buffer, state };

  if (op) {
    if (rest === op) {
      const ls = starts(t);
      const line = lineIndex(ls, caret);
      const last = Math.min(ls.length - 1, line + n - 1);
      return apply(op, buffer, state, ls[line], lineEnd(t, ls[last]), true, caret);
    }
    if (/^[ia]./s.test(rest)) {
      const o = textObject(t, caret, rest, count);
      return o ? apply(op, buffer, { ...state, column: undefined }, o.start, o.end, o.linewise) : keep;
    }
    if (!isMotion(rest)) return keep;
    const r = operatorRange(op, t, caret, rest, count, state.column, state.find);
    if (!r) return keep;
    return apply(op, buffer, { ...state, column: undefined }, r.start, r.end, r.linewise, Math.min(caret, r.to));
  }

  if (isMotion(rest)) {
    const m = motion(t, caret, rest, count, state.column, state.find);
    if (!m) return keep;
    return { buffer: { text: t, caret: normalCaret(t, m.to) }, state: { ...state, column: m.column } };
  }

  state = { ...state, column: undefined };
  const ls = lineStart(t, caret);
  const le = lineEnd(t, caret);
  if (rest[0] === "r") return caret + n > le ? keep : edit(buffer, state, t.slice(0, caret) + rest[1].repeat(n) + t.slice(caret + n), caret + n - 1);
  const insert = (at: number, text = t): { buffer: Buffer; state: EditorState } => ({
    buffer: { text, caret: at },
    state: { ...state, mode: "insert", insertStart: { text: t, caret } },
  });
  switch (rest) {
    case "i":
      return insert(caret);
    case "a":
      return insert(Math.min(le, caret + 1));
    case "I":
      return insert(firstNonBlank(t, ls));
    case "A":
      return insert(le);
    case "o":
      return insert(le + 1, t.slice(0, le) + "\n" + t.slice(le));
    case "O":
      return insert(ls, t.slice(0, ls) + "\n" + t.slice(ls));
    case "v":
    case "V":
      return { buffer: { ...buffer, anchor: caret }, state: { ...state, mode: rest === "v" ? "visual" : "visual-line" } };
    case "x":
      if (le === ls) return keep;
      return apply("d", buffer, state, caret, Math.min(le, caret + n), false);
    case "~": {
      const end = Math.min(le, caret + n);
      return edit(buffer, state, t.slice(0, caret) + recase(t.slice(caret, end), "~") + t.slice(end), end);
    }
    case "J":
      return join(buffer, state, caret, Math.max(2, n));
    case "p":
    case "P":
      return paste(rest, buffer, state, n);
    case "u":
      return history(buffer, state, n, "undo");
  }
  return keep;
}

function paste(key: "p" | "P", buffer: Buffer, state: EditorState, n: number): { buffer: Buffer; state: EditorState } {
  const { text: reg, linewise } = state.register;
  if (!reg && !linewise) return { buffer, state };
  const t = buffer.text;
  const caret = buffer.caret;
  let text: string;
  let at: number;
  if (linewise) {
    const lines = Array(n).fill(reg).join("\n");
    if (key === "p") {
      const le = lineEnd(t, caret);
      text = t.slice(0, le) + "\n" + lines + t.slice(le);
      at = firstNonBlank(text, le + 1);
    } else {
      const ls = lineStart(t, caret);
      text = t.slice(0, ls) + lines + "\n" + t.slice(ls);
      at = firstNonBlank(text, ls);
    }
  } else {
    const ins = reg.repeat(n);
    const pos = key === "P" || caret >= t.length || t[caret] === "\n" ? caret : caret + 1;
    text = t.slice(0, pos) + ins + t.slice(pos);
    at = pos + ins.length - 1;
  }
  return { buffer: { text, caret: normalCaret(text, at) }, state: step(state, buffer) };
}

/** Replaces [start, end) with the register, n times. Whole lines, in the register or selected, go on lines of their own. p keeps the replaced text in the register, P does not. */
function pasteOver(key: "p" | "P", buffer: Buffer, state: EditorState, start: number, end: number, line: boolean, n: number): { buffer: Buffer; state: EditorState } {
  const { text: reg, linewise } = state.register;
  if (!reg && !linewise) return { buffer, state };
  const t = buffer.text;
  const lines = line || linewise;
  const edge = linewise && !line ? "\n" : "";
  const ins = edge + Array(n).fill(reg).join(lines ? "\n" : "") + edge;
  const text = t.slice(0, start) + ins + t.slice(end);
  const caret = lines ? firstNonBlank(text, start + edge.length) : start + ins.length - 1;
  const register = key === "p" ? { text: t.slice(start, end), linewise: line } : state.register;
  return edit(buffer, { ...state, register }, text, caret);
}

function history(buffer: Buffer, state: EditorState, n: number, from: "undo" | "redo"): { buffer: Buffer; state: EditorState } {
  const to = from === "undo" ? "redo" : "undo";
  let b = buffer;
  let s = state;
  for (let k = 0; k < n && s[from].length; k++) {
    const prev = s[from].at(-1)!;
    s = { ...s, [from]: s[from].slice(0, -1), [to]: [...s[to], { text: b.text, caret: b.caret }] };
    b = { text: prev.text, caret: normalCaret(prev.text, prev.caret) };
  }
  return { buffer: b, state: s };
}

function visual(seq: string, buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  const { count, rest } = parse(seq, true);
  if (waits(rest, false, true)) return { buffer, state: { ...state, pending: seq } };
  state = complete(state, rest);
  const t = buffer.text;
  const anchor = buffer.anchor ?? buffer.caret;
  const lo = Math.min(anchor, buffer.caret);
  const hi = Math.max(anchor, buffer.caret);
  const line = state.mode === "visual-line";
  const start = line ? lineStart(t, lo) : lo;
  const end = line ? lineEnd(t, hi) : Math.min(t.length, hi + 1);
  const toNormal = (mode: Mode) => ({ buffer: { text: t, caret: buffer.caret }, state: { ...state, mode, column: undefined } });

  if (isMotion(rest)) {
    const m = motion(t, buffer.caret, rest, count, state.column, state.find);
    if (!m) return { buffer, state };
    return { buffer: { text: t, caret: normalCaret(t, m.to), anchor }, state: { ...state, column: m.column } };
  }
  if (/^[ia]./s.test(rest)) {
    // With more than one character selected, words and paragraphs extend the selection from the character after it.
    const extend = hi > lo && /[wWp]/.test(rest[1]);
    const from = extend ? (line ? lineEnd(t, hi) : hi) + 1 : buffer.caret;
    const o = from <= t.length ? textObject(t, from, rest, count) : null;
    if (!o || (o.start === o.end && !o.linewise)) return { buffer, state };
    const last = o.linewise ? normalCaret(t, o.end) : o.end - 1;
    const mode = o.linewise ? "visual-line" : extend ? state.mode : "visual";
    return { buffer: { text: t, caret: extend ? Math.max(hi, last) : last, anchor: extend ? lo : o.start }, state: { ...state, mode, column: undefined } };
  }
  if (rest[0] === "r") return edit(buffer, state, t.slice(0, start) + t.slice(start, end).replace(/[^\n]/gu, () => rest[1]) + t.slice(end), lo);
  switch (rest) {
    case "v":
      return line ? { buffer, state: { ...state, mode: "visual" } } : toNormal("normal");
    case "V":
      return line ? toNormal("normal") : { buffer, state: { ...state, mode: "visual-line" } };
    case "o":
      return { buffer: { text: t, caret: anchor, anchor: buffer.caret }, state: { ...state, column: undefined } };
    case "~":
    case "u":
    case "U":
      return edit(buffer, state, t.slice(0, start) + recase(t.slice(start, end), rest) + t.slice(end), lo);
    case "J":
      return join(buffer, state, lo, Math.max(2, t.slice(lo, hi).split("\n").length));
    case ">":
    case "<":
      return indent(rest, buffer, state, lo, hi, count ?? 1);
    case "p":
    case "P":
      return pasteOver(rest, buffer, state, start, end, line, count ?? 1);
    case "d":
    case "x":
    case "s":
    case "c":
    case "y": {
      const op = rest === "x" ? "d" : rest === "s" ? "c" : rest;
      return apply(op, { text: t, caret: buffer.caret }, { ...state, column: undefined }, start, end, line, lo);
    }
  }
  return { buffer, state };
}

/** Goes from insert to normal mode. What was typed is one undo step, and part of the change . repeats. */
function leaveInsert(buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  const t = buffer.text;
  const caret = buffer.caret > lineStart(t, buffer.caret) ? buffer.caret - 1 : buffer.caret;
  const changed = !!state.insertStart && state.insertStart.text !== t;
  let last = state.last;
  if (state.recording) {
    const { change, from } = state.recording;
    const before = from.text.slice(0, from.caret);
    const after = from.text.slice(from.caret);
    // Text that also changed elsewhere cannot be typed again at the caret, so . does nothing.
    const same = t.length >= from.text.length && t.startsWith(before) && t.endsWith(after);
    last = same ? { ...change, insert: t.slice(before.length, t.length - after.length) } : undefined;
  }
  return {
    buffer: { text: t, caret: normalCaret(t, caret) },
    state: { ...(changed ? step(state, state.insertStart!) : state), mode: "normal", pending: "", insertStart: undefined, column: undefined, last, recording: undefined },
  };
}

/** The change that seq, typed in the mode of state, makes if it changes anything. */
function changeOf(seq: string, buffer: Buffer, state: EditorState): Change {
  const { count, op, rest } = parse(seq, state.mode !== "normal");
  const change: Change = { keys: op + rest, count };
  if (state.mode === "normal") return change;
  const [start, end] = selection(buffer, state.mode);
  const selected = buffer.text.slice(start, end);
  const lines = selected.split("\n").length;
  const linewise = state.mode === "visual-line";
  return { ...change, span: { linewise, size: linewise ? lines : selected.length, inLine: lines === 1 } };
}

/** Runs seq in normal or a visual mode, and keeps change for . if it changes the text or goes to insert mode. */
function execute(seq: string, change: Change, buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  const r = state.mode === "normal" ? normal(seq, buffer, state) : visual(seq, buffer, state);
  if (r.state.mode === "insert") return { ...r, state: { ...r.state, recording: { change, from: r.buffer } } };
  const undo = state.mode === "normal" && change.keys === "u";
  return undo || r.buffer.text === buffer.text ? r : { ...r, state: { ...r.state, last: change } };
}

/** Runs the last change again from the caret, as one undo step. count replaces its own count. */
function repeat(count: number | undefined, buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  state = { ...state, pending: "" };
  if (!state.last) return { buffer, state };
  const change = { ...state.last, count: count ?? state.last.count };
  const { span, insert = "" } = change;
  const { text: t, caret } = buffer;
  let from = buffer;
  if (span) {
    // The caret stays at the start, so undo puts it back there.
    let anchor = caret + span.size - 1;
    if (span.linewise) {
      const ls = starts(t);
      anchor = ls[Math.min(ls.length, lineIndex(ls, caret) + span.size) - 1];
    } else if (span.inLine) {
      const le = lineEnd(t, caret);
      if (le === caret) return { buffer, state };
      anchor = Math.min(anchor, le - 1);
    }
    from = { text: t, caret, anchor: Math.min(anchor, t.length) };
    state = { ...state, mode: span.linewise ? "visual-line" : "visual" };
  }
  const r = execute(`${change.count ?? ""}${change.keys}`, change, from, state);
  if (r.state.mode !== "insert") return r;
  const at = r.buffer.caret;
  return leaveInsert({ text: r.buffer.text.slice(0, at) + insert + r.buffer.text.slice(at), caret: at + insert.length }, r.state);
}

/**
 * Runs one key. ⌃[ is Esc in every mode. In insert mode only Esc is handled. In normal and visual modes every key
 * without ⌘, ⌃ or ⌥ is handled (unknown keys do nothing), and ⌃r is redo in normal mode; other keys with ⌘, ⌃ or ⌥
 * are not handled.
 */
export function press(e: Key, buffer: Buffer, state: EditorState): Press {
  if (e.isComposing) return { buffer, state, handled: false };
  const t = buffer.text;
  const esc = isEsc(e);

  if (state.mode === "insert") {
    if (!esc) return { buffer, state, handled: false };
    return { ...leaveInsert(buffer, state), handled: true };
  }

  if (state.mode === "normal" && e.ctrlKey && !e.metaKey && !e.altKey && e.key === "r") {
    const r = history(buffer, { ...state, pending: "" }, 1, "redo");
    return { ...r, handled: true };
  }
  if (!esc && (e.metaKey || e.ctrlKey || e.altKey)) return { buffer, state, handled: false };

  // An arrow is not a character for f, t or r to take.
  const key = /[fFtTr]$/.test(state.pending) ? e.key : (arrows[e.key] ?? e.key);
  if (modifiers.has(key)) return { buffer, state, handled: true };
  if (esc || key === "Escape") {
    if (state.pending) return { buffer, state: { ...state, pending: "" }, handled: true };
    if (state.mode === "normal") return { buffer, state, handled: true, leave: true };
    return { buffer: { text: t, caret: buffer.caret }, state: { ...state, mode: "normal", column: undefined }, handled: true };
  }
  if (key === "Enter" && state.mode === "normal" && !state.pending && !e.shiftKey) return { buffer, state, handled: true, send: true };
  if (key.length !== 1) return { buffer, state: { ...state, pending: "" }, handled: true };

  const seq = state.pending + key;
  const change = changeOf(seq, buffer, state);
  const r = state.mode === "normal" && change.keys === "." ? repeat(change.count, buffer, state) : execute(seq, change, buffer, state);
  return { ...r, handled: true };
}

/** The selection the textarea shows for a buffer in a mode: [start, end). A block of one character in normal mode, the range in visual modes, the caret in insert mode. */
export function selection(buffer: Buffer, mode: Mode): [number, number] {
  const t = buffer.text;
  const c = buffer.caret;
  if (mode === "insert") return [c, c];
  if (mode === "normal") return c < t.length && t[c] !== "\n" ? [c, c + 1] : [c, c];
  const a = buffer.anchor ?? c;
  const lo = Math.min(a, c);
  const hi = Math.max(a, c);
  if (mode === "visual") return [lo, Math.min(t.length, hi + 1)];
  return [lineStart(t, lo), lineEnd(t, hi)];
}
