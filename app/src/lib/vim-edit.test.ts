import { describe, expect, it } from "vitest";
import { initial, press, selection, type Buffer, type EditorState, type Mode } from "./vim-edit";

const named: Record<string, Partial<KeyboardEvent>> = {
  "<Esc>": { key: "Escape" },
  "<CR>": { key: "Enter" },
  "<C-r>": { key: "r", ctrlKey: true },
  "<Down>": { key: "ArrowDown" },
  "<Up>": { key: "ArrowUp" },
  "<Left>": { key: "ArrowLeft" },
  "<Right>": { key: "ArrowRight" },
  "<Shift>": { key: "Shift", shiftKey: true },
};

const event = (e: Partial<KeyboardEvent>) => ({ key: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...e });

/** Reads "ab|c" as the text "abc" with the caret at 2. */
const parse = (s: string): Buffer => ({ text: s.replace("|", ""), caret: s.indexOf("|") });
const show = (b: Buffer) => b.text.slice(0, b.caret) + "|" + b.text.slice(b.caret);

/** Types keys from normal mode: <Esc>-style names, {text} typed in insert mode, any other character as itself. */
function run(start: string, keys: string, state: EditorState = { ...initial(), mode: "normal" }) {
  let buffer = parse(start);
  for (const k of keys.match(/<[^>]+>|\{[^}]*\}|./gs) ?? []) {
    if (k.startsWith("{")) {
      const s = k.slice(1, -1);
      buffer = { text: buffer.text.slice(0, buffer.caret) + s + buffer.text.slice(buffer.caret), caret: buffer.caret + s.length };
      continue;
    }
    const r = press(event(named[k] ?? { key: k, shiftKey: k !== k.toLowerCase() }), buffer, state);
    expect(r.handled, `key ${k}`).toBe(true);
    buffer = r.buffer;
    state = r.state;
  }
  return { buffer, state };
}

type Row = [start: string, keys: string, want: string, mode?: Mode, register?: string | [string, "lines"]];

const rows: Row[] = [
  // moves
  ["ab|c def", "h", "a|bc def"],
  ["|abc", "h", "|abc"],
  ["a|bc", "l", "ab|c"],
  ["ab|c", "l", "ab|c"],
  ["a|bcdef", "3l", "abcd|ef"],
  ["abc\nd|ef", "h", "abc\n|def"],
  ["|abc\ndef", "j", "abc\n|def"],
  ["|abc\ndef", "<Down>", "abc\n|def"],
  ["abc\n|def", "k", "|abc\ndef"],
  ["ab|c\nd\nxyz", "jj", "abc\nd\nxy|z"],
  ["ab|c\nd", "jk", "ab|c\nd"],
  ["|a\nb\nc\nd", "2j", "a\nb\n|c\nd"],
  ["|a\n\nb", "j", "a\n|\nb"],
  ["a|bc", "j", "a|bc"],
  ["|foo bar", "w", "foo |bar"],
  ["|foo.bar", "w", "foo|.bar"],
  ["|foo bar baz", "2w", "foo bar |baz"],
  ["f|oo\n\nbar", "w", "foo\n|\nbar"],
  ["foo |bar", "b", "|foo bar"],
  ["foo bar |baz", "2b", "|foo bar baz"],
  ["foo\n|bar", "b", "|foo\nbar"],
  ["|foo bar", "e", "fo|o bar"],
  ["|foo bar", "2e", "foo ba|r"],
  ["  ab|c", "0", "|  abc"],
  ["  ab|c", "^", "  |abc"],
  ["|abc def", "$", "abc de|f"],
  ["|abc\ndef", "2$", "abc\nde|f"],
  ["a\n|b\nc", "gg", "|a\nb\nc"],
  ["a\n|b\nc", "G", "a\nb\n|c"],
  ["|a\nb\nc", "2G", "a\n|b\nc"],
  ["a\nb\n|c", "2gg", "a\n|b\nc"],
  ["|", "j", "|"],
  // to insert, then Esc: the caret goes one left, except at a line start
  ["ab|c", "i<Esc>", "a|bc"],
  ["ab|c", "a<Esc>", "ab|c"],
  ["  ab|c", "I<Esc>", " | abc"],
  ["a|bc", "A<Esc>", "ab|c"],
  ["a|bc\nd", "o<Esc>", "abc\n|\nd"],
  ["a|bc", "O<Esc>", "|\nabc"],
  ["ab|c", "i{xy}<Esc>", "abx|yc"],
  ["ab|c", "i", "ab|c", "insert"],
  ["ab|c", "3i<Esc>", "a|bc"],
  // edits
  ["a|bc", "x", "a|c", "normal", "b"],
  ["a|bcde", "3x", "a|e", "normal", "bcd"],
  ["ab|c", "x", "a|b", "normal", "c"],
  ["a\n|\nb", "x", "a\n|\nb"],
  ["a|bc def", "D", "|a", "normal", "bc def"],
  ["a|bc def", "C", "a|", "insert", "bc def"],
  ["|ab", "x2p", "ba|a", "normal", "a"],
  // operators
  ["a\n|b\nc", "dd", "a\n|c", "normal", ["b", "lines"]],
  ["a\nb\n|c", "dd", "a\n|b", "normal", ["c", "lines"]],
  ["|a\nb\nc", "2dd", "|c", "normal", ["a\nb", "lines"]],
  ["|a\nb\nc", "d2d", "|c", "normal", ["a\nb", "lines"]],
  ["a\n  |b\nc", "cc", "a\n|\nc", "insert", ["  b", "lines"]],
  ["|foo bar", "dw", "|bar", "normal", "foo "],
  ["|a b c d", "d3w", "|d", "normal", "a b c "],
  ["|a b c d", "2d2w", "|", "normal", "a b c d"],
  ["|foo bar", "cw", "| bar", "insert", "foo"],
  ["|foo\nbar", "dw", "|\nbar", "normal", "foo"],
  ["|foo bar", "de", "| bar", "normal", "foo"],
  ["foo b|ar", "d0", "|ar", "normal", "foo b"],
  ["fo|o bar", "d$", "f|o", "normal", "o bar"],
  ["|a\nb\nc", "dj", "|c", "normal", ["a\nb", "lines"]],
  ["a\n|b\nc", "dk", "|c", "normal", ["a\nb", "lines"]],
  ["a\nb\n|c", "dj", "a\nb\n|c"],
  ["a\n|b\nc", "dG", "|a", "normal", ["b\nc", "lines"]],
  ["a\n|b\nc", "dgg", "|c", "normal", ["a\nb", "lines"]],
  ["|a\nb", "yyp", "a\n|a\nb", "normal", ["a", "lines"]],
  ["a\n|b", "yyP", "a\n|b\nb", "normal", ["b", "lines"]],
  ["|foo bar", "ywP", "foo| foo bar", "normal", "foo "],
  ["foo |bar", "yb", "|foo bar", "normal", "foo "],
  ["|abc", "d<Esc>x", "|bc", "normal", "a"],
  // undo and redo
  ["ab|c", "a{xy}<Esc>u", "ab|c"],
  ["ab|c", "a{xy}<Esc>u<C-r>", "abcx|y"],
  ["a\n|b\nc", "ddu", "a\n|b\nc"],
  ["a\n|b\nc", "ddu<C-r>", "a\n|c"],
  ["|abc", "xxu", "|bc"],
  ["|abc", "xx2u", "|abc"],
  ["|abc", "u", "|abc"],
  ["|foo bar", "cw{baz}<Esc>u", "|foo bar"],
  // visual
  ["|foo bar baz", "vwd", "|ar baz", "normal", "foo b"],
  ["foo |bar baz", "vbd", "|ar baz", "normal", "foo b"],
  ["|foo bar", "vey", "|foo bar", "normal", "foo"],
  ["|a\nb\nc", "Vjyp", "a\n|a\nb\nb\nc", "normal", ["a\nb", "lines"]],
  ["|foo bar", "vec", "| bar", "insert", "foo"],
  ["a|b\ncd", "vVd", "|cd", "normal", ["ab", "lines"]],
  ["a|b\ncd", "Vvd", "|a\ncd", "normal", "b"],
  ["a|bc", "vl<Esc>", "ab|c"],
  ["a|bc", "vv", "a|bc"],
  ["a|bc", "VV", "a|bc"],
  ["a|bcd", "v2lx", "|a", "normal", "bcd"],
  ["a\n|b\nc", "VGd", "|a", "normal", ["b\nc", "lines"]],
  // keys that are not commands
  ["a|bc", "q", "a|bc"],
  ["a|bc", "<Shift>", "a|bc"],
  ["a|bc", "zx", "a|c", "normal", "b"],
];

describe("press", () => {
  it.each(rows)("%j then %j gives %j", (start, keys, want, mode = "normal", register) => {
    const { buffer, state } = run(start, keys);
    expect(show(buffer)).toBe(want);
    expect(state.mode).toBe(mode);
    if (register !== undefined) {
      const [text, lines] = Array.isArray(register) ? register : [register, ""];
      expect(state.register).toEqual({ text, linewise: lines === "lines" });
    }
  });

  it("keeps a count and an operator pending", () => {
    expect(run("|abc", "2d").state.pending).toBe("2d");
    expect(run("|abc", "g").state.pending).toBe("g");
    expect(run("|abc", "2dw").state.pending).toBe("");
  });

  it("only handles Esc in insert mode", () => {
    const state = initial();
    expect(press(event({ key: "x" }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Enter" }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Escape" }), parse("a|b"), state).handled).toBe(true);
  });

  it("leaves on Esc and sends on ⏎ in normal mode", () => {
    const state: EditorState = { ...initial(), mode: "normal" };
    expect(press(event({ key: "Escape" }), parse("a|b"), state)).toMatchObject({ handled: true, leave: true });
    expect(press(event({ key: "Enter" }), parse("a|b"), state)).toMatchObject({ handled: true, send: true });
    expect(press(event({ key: "Enter" }), parse("a|b"), { ...state, mode: "visual" }).send).toBeUndefined();
  });

  it("lets keys with ⌘, ⌃ or ⌥ through, except ⌃r in normal mode", () => {
    const state: EditorState = { ...initial(), mode: "normal" };
    expect(press(event({ key: "k", metaKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Enter", metaKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "x", altKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "r", ctrlKey: true }), parse("a|b"), state).handled).toBe(true);
    expect(press(event({ key: "r", ctrlKey: true }), parse("a|b"), { ...state, mode: "visual" }).handled).toBe(false);
  });

  it("leaves keys typed while composing alone", () => {
    const state: EditorState = { ...initial(), mode: "normal" };
    expect(press(event({ key: "x", isComposing: true }), parse("a|b"), state).handled).toBe(false);
  });

  it("makes one insert session one undo step", () => {
    const { state } = run("|", "i{a}{b}{c}<Esc>");
    expect(state.undo).toEqual([{ text: "", caret: 0 }]);
  });
});

describe("selection", () => {
  it("is the caret in insert mode, a block in normal mode, the range in visual modes", () => {
    expect(selection({ text: "abc", caret: 1 }, "insert")).toEqual([1, 1]);
    expect(selection({ text: "abc", caret: 1 }, "normal")).toEqual([1, 2]);
    expect(selection({ text: "a\n\nb", caret: 2 }, "normal")).toEqual([2, 2]);
    expect(selection({ text: "", caret: 0 }, "normal")).toEqual([0, 0]);
    expect(selection({ text: "abcde", caret: 1, anchor: 3 }, "visual")).toEqual([1, 4]);
    expect(selection({ text: "abcde", caret: 4, anchor: 1 }, "visual")).toEqual([1, 5]);
    expect(selection({ text: "ab\ncd\nef", caret: 4, anchor: 1 }, "visual-line")).toEqual([0, 5]);
  });
});
