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
}

/** The state of a box that just took the focus: insert mode, nothing pending, an empty register and history. */
export function initial(): EditorState {
  return { mode: "insert", pending: "", register: { text: "", linewise: false }, undo: [], redo: [] };
}

/** The state after the box takes the focus again: insert mode, nothing pending; the register and history stay. */
export function refocus(state: EditorState, buffer: Buffer): EditorState {
  return { ...state, mode: "insert", pending: "", insertStart: { text: buffer.text, caret: buffer.caret }, column: undefined };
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

type Op = "d" | "c" | "y";
type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

const arrows: Record<string, string> = { ArrowLeft: "h", ArrowRight: "l", ArrowDown: "j", ArrowUp: "k" };
const modifiers = new Set(["Shift", "Meta", "Control", "Alt", "AltGraph", "CapsLock", "Fn"]);
const motions = new Set(["h", "l", "j", "k", "w", "b", "e", "0", "^", "$", "G", "gg"]);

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
/** 0 for a blank, 1 for a word character, 2 for any other character. */
const cls = (ch: string) => (/\s/.test(ch) ? 0 : /\w/.test(ch) ? 1 : 2);
const emptyLine = (t: string, i: number) => t[i] === "\n" && (i === 0 || t[i - 1] === "\n");

/** Keeps a normal-mode caret inside the text and off the newline that ends a line, except on an empty line. */
export function normalCaret(t: string, i: number): number {
  i = Math.max(0, Math.min(i, t.length));
  const s = lineStart(t, i);
  const e = lineEnd(t, i);
  return e > s && i >= e ? e - 1 : i;
}

function wordForward(t: string, i: number): number {
  const n = t.length;
  if (i >= n) return n;
  const start = i;
  const c = cls(t[i]);
  if (c !== 0) while (i < n && cls(t[i]) === c) i++;
  while (i < n && cls(t[i]) === 0) {
    if (i > start && emptyLine(t, i)) return i;
    i++;
  }
  return i;
}

function wordEnd(t: string, i: number): number {
  const n = t.length;
  i++;
  while (i < n && cls(t[i]) === 0) i++;
  if (i >= n) return Math.max(0, n - 1);
  const c = cls(t[i]);
  while (i + 1 < n && cls(t[i + 1]) === c) i++;
  return i;
}

function wordBack(t: string, i: number): number {
  i--;
  while (i > 0 && cls(t[i]) === 0 && !emptyLine(t, i)) i--;
  if (i <= 0) return 0;
  if (emptyLine(t, i)) return i;
  const c = cls(t[i]);
  while (i > 0 && cls(t[i - 1]) === c) i--;
  return i;
}

/** Where a move key goes from caret, count times, or null when it cannot move (j on the last line). gg and G take count as a line number. */
export function motion(t: string, caret: number, key: string, count?: number, column?: number): Motion | null {
  const n = count ?? 1;
  const repeat = (f: (t: string, i: number) => number) => {
    let i = caret;
    for (let k = 0; k < n; k++) i = f(t, i);
    return i;
  };
  switch (key) {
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
      return { to: repeat(wordForward), linewise: false, inclusive: false };
    case "b":
      return { to: repeat(wordBack), linewise: false, inclusive: false };
    case "e":
      return { to: repeat(wordEnd), linewise: false, inclusive: true };
  }
  return null;
}

/** Pushes before on the undo history, as one step, and forgets what was undone. */
const step = (state: EditorState, before: Buffer): EditorState => ({ ...state, undo: [...state.undo, { text: before.text, caret: before.caret }], redo: [] });

/** Runs op on [start, end) of buffer: whole lines when linewise (end is the end of the last line, without its newline). */
export function apply(op: Op, buffer: Buffer, state: EditorState, start: number, end: number, linewise: boolean, yankCaret = start): { buffer: Buffer; state: EditorState } {
  const t = buffer.text;
  const register = { text: t.slice(start, end), linewise };
  const before = { text: t, caret: buffer.caret };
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
function operatorRange(op: Op, t: string, caret: number, key: string, count: number | undefined, column?: number): { start: number; end: number; linewise: boolean; to: number } | null {
  if (op === "c" && key === "w" && caret < t.length && cls(t[caret]) !== 0) {
    // cw on a word changes to its end, like ce.
    let to = caret;
    while (to + 1 < t.length && cls(t[to + 1]) === cls(t[caret])) to++;
    for (let k = 1; k < (count ?? 1); k++) to = wordEnd(t, to);
    return { start: caret, end: to + 1, linewise: false, to };
  }
  const m = motion(t, caret, key, count, column);
  if (!m) return null;
  let start = Math.min(caret, m.to);
  let end = Math.max(caret, m.to);
  if (m.linewise) return { start: lineStart(t, start), end: lineEnd(t, end), linewise: true, to: m.to };
  if (m.inclusive) end = Math.min(t.length, end + 1);
  if (key === "w") {
    // A w that crosses the end of a line stops there, so dw on the last word keeps the newline.
    const nl = t.slice(start, end).lastIndexOf("\n");
    if (nl > 0) end = start + nl;
  }
  return { start, end, linewise: false, to: m.to };
}

/** Parses keys typed in normal mode: [count] [operator [count]] command. */
function parse(seq: string, visual: boolean) {
  const m = (visual ? /^([1-9]\d*)?()()(.*)$/s : /^([1-9]\d*)?([dcy])?([1-9]\d*)?(.*)$/s).exec(seq)!;
  const [, c1, op, c2, rest] = m;
  const count = c1 || c2 ? Number(c1 || 1) * Number(c2 || 1) : undefined;
  return { count, op: (op || "") as Op | "", rest };
}

function normal(seq: string, buffer: Buffer, state: EditorState): { buffer: Buffer; state: EditorState } {
  const { count, op, rest } = parse(seq, false);
  if (rest === "" || rest === "g") return { buffer, state: { ...state, pending: seq } };
  state = { ...state, pending: "" };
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
    if (!motions.has(rest)) return keep;
    const r = operatorRange(op, t, caret, rest, count, state.column);
    if (!r) return keep;
    return apply(op, buffer, { ...state, column: undefined }, r.start, r.end, r.linewise, Math.min(caret, r.to));
  }

  if (motions.has(rest)) {
    const m = motion(t, caret, rest, count, state.column);
    if (!m) return keep;
    return { buffer: { text: t, caret: normalCaret(t, m.to) }, state: { ...state, column: m.column } };
  }

  state = { ...state, column: undefined };
  const ls = lineStart(t, caret);
  const le = lineEnd(t, caret);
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
    case "D":
    case "C": {
      const r = operatorRange(rest === "D" ? "d" : "c", t, caret, "$", count);
      return r ? apply(rest === "D" ? "d" : "c", buffer, state, r.start, r.end, false) : keep;
    }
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
  if (rest === "" || rest === "g") return { buffer, state: { ...state, pending: seq } };
  state = { ...state, pending: "" };
  const t = buffer.text;
  const anchor = buffer.anchor ?? buffer.caret;
  const lo = Math.min(anchor, buffer.caret);
  const hi = Math.max(anchor, buffer.caret);
  const line = state.mode === "visual-line";
  const toNormal = (mode: Mode) => ({ buffer: { text: t, caret: buffer.caret }, state: { ...state, mode, column: undefined } });

  if (motions.has(rest)) {
    const m = motion(t, buffer.caret, rest, count, state.column);
    if (!m) return { buffer, state };
    return { buffer: { text: t, caret: normalCaret(t, m.to), anchor }, state: { ...state, column: m.column } };
  }
  switch (rest) {
    case "v":
      return line ? { buffer, state: { ...state, mode: "visual" } } : toNormal("normal");
    case "V":
      return line ? toNormal("normal") : { buffer, state: { ...state, mode: "visual-line" } };
    case "d":
    case "x":
    case "c":
    case "y": {
      const op = rest === "x" ? "d" : rest;
      const start = line ? lineStart(t, lo) : lo;
      const end = line ? lineEnd(t, hi) : Math.min(t.length, hi + 1);
      return apply(op, { text: t, caret: buffer.caret }, { ...state, column: undefined }, start, end, line, lo);
    }
  }
  return { buffer, state };
}

/**
 * Runs one key. In insert mode only Esc is handled. In normal and visual modes every key without ⌘, ⌃ or ⌥ is
 * handled (unknown keys do nothing), and ⌃r is redo; other keys with ⌘, ⌃ or ⌥ are not handled.
 */
export function press(e: Key, buffer: Buffer, state: EditorState): Press {
  if (e.isComposing) return { buffer, state, handled: false };
  const t = buffer.text;

  if (state.mode === "insert") {
    if (e.key !== "Escape" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return { buffer, state, handled: false };
    const caret = buffer.caret > lineStart(t, buffer.caret) ? buffer.caret - 1 : buffer.caret;
    const changed = !!state.insertStart && state.insertStart.text !== t;
    const next: EditorState = { ...(changed ? step(state, state.insertStart!) : state), mode: "normal", pending: "", insertStart: undefined, column: undefined };
    return { buffer: { text: t, caret: normalCaret(t, caret) }, state: next, handled: true };
  }

  if (state.mode === "normal" && e.ctrlKey && !e.metaKey && !e.altKey && e.key === "r") {
    const r = history(buffer, { ...state, pending: "" }, 1, "redo");
    return { ...r, handled: true };
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return { buffer, state, handled: false };

  const key = arrows[e.key] ?? e.key;
  if (modifiers.has(key)) return { buffer, state, handled: true };
  if (key === "Escape") {
    if (state.pending) return { buffer, state: { ...state, pending: "" }, handled: true };
    if (state.mode === "normal") return { buffer, state, handled: true, leave: true };
    return { buffer: { text: t, caret: buffer.caret }, state: { ...state, mode: "normal", column: undefined }, handled: true };
  }
  if (key === "Enter" && state.mode === "normal" && !state.pending && !e.shiftKey) return { buffer, state, handled: true, send: true };
  if (key.length !== 1) return { buffer, state: { ...state, pending: "" }, handled: true };

  const seq = state.pending + key;
  const r = state.mode === "normal" ? normal(seq, buffer, state) : visual(seq, buffer, state);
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
