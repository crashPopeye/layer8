import { describe, expect, it } from "vitest";
import { initial, press, refocus, selection, type Buffer, type EditorState, type Mode } from "./vim-edit";

const named: Record<string, Partial<KeyboardEvent>> = {
  "<Esc>": { key: "Escape" },
  "<C-[>": { key: "[", ctrlKey: true },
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
    if (k.length > 1 && k.startsWith("{")) {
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
  // find
  ["|foo xbar xb", "fx", "foo |xbar xb"],
  ["|foo xbar xb", "2fx", "foo xbar |xb"],
  ["|foo xbar", "tx", "foo| xbar"],
  ["foo xba|r", "Fo", "fo|o xbar"],
  ["foo xba|r", "To", "foo| xbar"],
  ["|foo\nxbar", "fx", "|foo\nxbar"],
  ["|foo x", "2fx", "|foo x"],
  ["|a1b", "f1", "a|1b"],
  ["|foo hbar", "f<Left>", "|foo hbar"],
  ["|a,b,c,d", "f,;", "a,b|,c,d"],
  ["|a,b,c,d", "f,2;", "a,b,c|,d"],
  ["|a,b,c,d", "f,;,", "a|,b,c,d"],
  ["|a,b,c,d", "t,;", "a,|b,c,d"],
  ["|a,b", ";", "|a,b"],
  // find with an operator
  ["|foo xbar", "dtx", "|xbar", "normal", "foo "],
  ["|foo bar baz", "dt ", "| bar baz", "normal", "foo"],
  ["|foo xbar", "dfx", "|bar", "normal", "foo x"],
  ["|a,b,c,d", "d2t,", "|,c,d", "normal", "a,b"],
  ["|a,b,c,d", "2dt,", "|,c,d", "normal", "a,b"],
  ["|a,b,c,d", "t,d;", "|,c,d", "normal", "a,b"],
  ["a|xb", "dtb", "a|b", "normal", "x"],
  ["foo xba|r", "dFx", "foo |r", "normal", "xba"],
  ["foo xba|r", "dTx", "foo x|r", "normal", "ba"],
  ["|foo(bar)", "ct({baz}<Esc>", "ba|z(bar)", "normal", "foo"],
  ["|foo xbar", "yfxP", "foo |xfoo xbar", "normal", "foo x"],
  ["|foo", "dtz", "|foo", "normal", ""],
  ["|foo", "dtzx", "|oo", "normal", "f"],
  ["|foo xbar", "dtxu", "|foo xbar"],
  ["|foo xbar", "dt<Esc>x", "|oo xbar", "normal", "f"],
  ["|foo xbar", "dt<C-[>x", "|oo xbar", "normal", "f"],
  ["|foo Xbar", "dt<Shift>X", "|Xbar", "normal", "foo "],
  ["|foo xbar", "vtxd", "|xbar", "normal", "foo "],
  ["|a,b,c", "vf,;d", "|c", "normal", "a,b,"],
  // join
  ["f|oo\nbar", "J", "foo| bar"],
  ["f|oo  \n  bar", "J", "foo  |bar"],
  ["|foo(\n  )", "J", "foo(|)"],
  ["|foo\n\nbar", "J", "fo|o\nbar"],
  ["|\nbar", "J", "|bar"],
  ["|a\nb\nc\nd", "3J", "a b| c\nd"],
  ["|a\nb", "9J", "a| b"],
  ["a\n|b", "J", "a\n|b"],
  ["|a\nb\nc", "JJ", "a b| c"],
  ["|a\nb", "Ju", "|a\nb"],
  ["|a\nb\nc\nd", "VjjJ", "a b| c\nd"],
  ["|a\nb\nc", "vJ", "a| b\nc"],
  ["|a", "vJ", "|a"],
  // ⌃[ is Esc
  ["ab|c", "i<C-[>", "a|bc"],
  ["a|bc", "vl<C-[>", "ab|c"],
  // WORD moves
  ["|a.b/c d", "W", "a.b/c |d"],
  ["|a.b c/d e", "2W", "a.b c/d |e"],
  ["a.b/c |d", "B", "|a.b/c d"],
  ["|a.b/c d", "E", "a.b/|c d"],
  ["foo |bar", "ge", "fo|o bar"],
  ["foo.b|ar", "ge", "foo|.bar"],
  ["a b |c", "2ge", "|a b c"],
  ["foo\n\n|bar", "ge", "foo\n|\nbar"],
  ["a.b |c", "gE", "a.|b c"],
  ["|a.b/c d", "dW", "|d", "normal", "a.b/c "],
  ["|a.b/c d", "cW", "| d", "insert", "a.b/c"],
  ["|a.b c.d e", "2cW", "| e", "insert", "a.b c.d"],
  ["|a.b/c d", "yE", "|a.b/c d", "normal", "a.b/c"],
  ["|a.b\nc", "dW", "|\nc", "normal", "a.b"],
  ["a.b/c |d", "dB", "|d", "normal", "a.b/c "],
  ["foo |bar", "dge", "fo|ar", "normal", "o b"],
  ["foo\n|\nbar", "dge", "f|o\nbar", "normal", "o\n"],
  ["|foo", "dge", "|foo"],
  ["|a.b/c d", "vEd", "| d", "normal", "a.b/c"],
  ["|été d", "dw", "|d", "normal", "été "],
  // text objects: words
  ["foo b|ar baz", "daw", "foo |baz", "normal", "bar "],
  ["foo b|ar baz", "diw", "foo | baz", "normal", "bar"],
  ["foo b|ar baz", "ciw", "foo | baz", "insert", "bar"],
  ["foo b|ar baz", "yiw", "foo |bar baz", "normal", "bar"],
  ["foo b|ar", "daw", "fo|o", "normal", " bar"],
  ["a\n  f|oo", "daw", "a\n | ", "normal", "foo"],
  ["foo| bar baz", "daw", "foo| baz", "normal", " bar"],
  ["a |  b", "diw", "a|b", "normal", "   "],
  ["|a b c", "2daw", "|c", "normal", "a b "],
  ["|a b c", "3diw", "| c", "normal", "a b"],
  ["x a.|b/c y", "daW", "x |y", "normal", "a.b/c "],
  ["un |été ici", "daw", "un |ici", "normal", "été "],
  ["foo| \nbar", "daw", "foo| \nbar"],
  ["a\n|\nb", "ciw", "a\n|\nb", "insert"],
  // text objects: quotes
  ['a "b|c" d', 'di"', 'a "|" d', "normal", "bc"],
  ['|a "bc" d', 'ci"', 'a "|" d', "insert", "bc"],
  ['a "b|c" d', 'da"', "a |d", "normal", '"bc" '],
  ['a "b|c"', 'da"', "|a", "normal", ' "bc"'],
  ['"a\\"|b" c', 'di"', '"|" c', "normal", 'a\\"b'],
  ["'a' 'b|c'", "di'", "'a' '|'", "normal", "bc"],
  ["|`a`", "ci`", "`|`", "insert", "a"],
  ['|""', 'ci"', '"|"', "insert"],
  ['"a|\nb"', 'di"', '"a|\nb"'],
  // text objects: brackets
  ["f(a, |b)", "ci(", "f(|)", "insert", "a, b"],
  ["f(a, |b)", "da)", "|f", "normal", "(a, b)"],
  ["f|(a)", "dib", "f(|)", "normal", "a"],
  ["f(a|)", "dib", "f(|)", "normal", "a"],
  ["(|a (b) c)", "di(", "(|)", "normal", "a (b) c"],
  ["((|a) b)", "2di(", "(|)", "normal", "(a) b"],
  ["((|a) b)", "3di(", "((|a) b)"],
  ["(|a", "di(", "(|a"],
  ["x[|1]", "di[", "x[|]", "normal", "1"],
  ["<|b>c", "da<", "|c", "normal", "<b>"],
  ["{\n  a|b\n}", "di{", "{\n|}", "normal", ["  ab", "lines"]],
  ["{\n  a|b\n}", "daB", "|", "normal", "{\n  ab\n}"],
  ["|{\n}", "di{", "|{\n}"],
  // text objects: paragraphs
  ["a\n|b\n\nc", "dip", "|\nc", "normal", ["a\nb", "lines"]],
  ["a\n|b\n\nc", "dap", "|c", "normal", ["a\nb\n", "lines"]],
  ["a\n\n|b", "dap", "|a", "normal", ["\nb", "lines"]],
  ["a\n|b\n\nc", "yip", "|a\nb\n\nc", "normal", ["a\nb", "lines"]],
  ["a\n|\nb\nc", "dap", "|a", "normal", ["\nb\nc", "lines"]],
  // text objects: visual
  ["foo b|ar baz", "viwd", "foo | baz", "normal", "bar"],
  ["|a b c", "vawawd", "|c", "normal", "a b "],
  ["f|oo\nbar", "viwiwd", "|\nbar", "normal", "foo"],
  ['a "b|c" d', 'vi"d', 'a "|" d', "normal", "bc"],
  ["a\n|b\n\nc", "vip", "a\n|b\n\nc", "visual-line"],
  ["a\n|b\n\nc", "vapd", "|c", "normal", ["a\nb\n", "lines"]],
  ["a\nb\n|\nc\nd", "vkipipd", "|a", "normal", ["b\n\nc\nd", "lines"]],
  ["foo b|ar", "Viwd", "foo| ", "normal", "bar"],
  // text objects: no such object
  ["foo b|ar", "daz", "foo b|ar"],
  ["foo b|ar", "di(", "foo b|ar"],
  ["foo b|ar", "vazd", "foo b|r", "normal", "a"],
  // find: more counts and repeats
  ["|foo boo", "2fo", "fo|o boo"],
  ["|a,b\n,c", "2f,", "|a,b\n,c"],
  ["|a,b,c,d", "t,2;", "a,|b,c,d"],
  ["a,b,|c", "T,;", "a,|b,c"],
  ["|a,b,c", "2f,,", "a|,b,c"],
  ["|a,b,c", "t,,", "|a,b,c"],
  ["|a,b,c", "cf,", "|b,c", "insert", "a,"],
  ["|a,b,c", "f,d;", "a|c", "normal", ",b,"],
  // matching brackets
  ["|a(b[c])", "%", "a(b[c]|)"],
  ["f(a|)", "%", "f|(a)"],
  ["f|(a\nb)", "%", "f(a\nb|)"],
  ["|a < b (c)", "%", "a < b (c|)"],
  ["|(a", "%", "|(a"],
  ["|abc", "%", "|abc"],
  ["|f(a) b", "d%", "| b", "normal", "f(a)"],
  ["f(a|)", "d%", "|f", "normal", "(a)"],
  ["|(a) b", "v%d", "| b", "normal", "(a)"],
  // paragraph moves
  ["|a\nb\n\nc", "}", "a\nb\n|\nc"],
  ["|a\n\nb\n\nc", "2}", "a\n\nb\n|\nc"],
  ["|a\nbc", "}", "a\nb|c"],
  ["a\n\nb\n|c", "{", "a\n|\nb\nc"],
  ["a\nb|c", "{", "|a\nbc"],
  ["|a\nb\n\nc", "d}", "|\nc", "normal", ["a\nb", "lines"]],
  ["a|b\n\nc", "d}", "|a\n\nc", "normal", "b"],
  ["a\n\n|b", "d}", "a\n\n|", "normal", "b"],
  ["a\n\nb\n|c", "d{", "a\n|c", "normal", ["\nb", "lines"]],
  ["|a\n\nb", "v}d", "|b", "normal", "a\n\n"],
  // short names of other commands
  ["a|bc", "s", "a|c", "insert", "b"],
  ["|abc", "2s", "|c", "insert", "ab"],
  ["a\n|b", "S", "a\n|", "insert", ["b", "lines"]],
  ["ab|c", "X", "a|c", "normal", "b"],
  ["abc|d", "2X", "a|d", "normal", "bc"],
  ["a|b\nc", "Yp", "ab\n|ab\nc", "normal", ["ab", "lines"]],
  ["|a\nb\nc", "2Y", "|a\nb\nc", "normal", ["a\nb", "lines"]],
  ["|a\nb\nc", "2D", "|\nc", "normal", "a\nb"],
  // replace and change case
  ["a|bc", "rx", "a|xc"],
  ["a|bcd", "2rx", "ax|xd"],
  ["a|bc", "r5", "a|5c"],
  ["a|bc", "3rx", "a|bc"],
  ["a|b\ncd", "2rx", "a|b\ncd"],
  ["|aBc", "2~", "Ab|c"],
  ["ab|c", "5~", "ab|C"],
  ["é|à", "~", "é|À"],
  ["|ßa", "~", "ß|a"],
  // join over an empty line
  ["|a\n\nb", "3J", "a| b"],
  // indent
  ["|a\nb", ">>", "  |a\nb"],
  ["|a\nb\nc", "2>>", "  |a\n  b\nc"],
  ["|a\nb\nc", ">j", "  |a\n  b\nc"],
  ["|a\n\nb", ">G", "  |a\n\n  b"],
  ["a|b c", ">w", "  |ab c"],
  ["f(\n|a\n)", ">i(", "f(\n  |a\n)"],
  ["  |a", "<<", "|a"],
  ["|   a", "<<", " |a"],
  ["|\ta", "<<", "|a"],
  ["  a\n  |b", "<k", "|a\nb"],
  // visual edits
  ["a|bcd", "vlohd", "|d", "normal", "abc"],
  ["a|bc", "vlo", "a|bc", "visual"],
  ["a|b\ncd", "vjrx", "a|x\nxx"],
  ["|aB", "vl~", "|Ab"],
  ["|ABc", "vlu", "|abc"],
  ["|foo bar", "veU", "|FOO bar"],
  ["|ab\nc", "VU", "|AB\nc"],
  ["|a\nb", "Vj>", "  |a\n  b"],
  ["|a\nb", "V2>", "    |a\nb"],
  ["    |a", "v<", "  |a"],
  ["|abc", "vls", "|c", "insert", "ab"],
  ["|foo bar", "yiwwviwp", "foo fo|o", "normal", "bar"],
  ["|foo bar", "yiwwviwP", "foo fo|o", "normal", "foo"],
  ["|foo bar", "yiwwviw2p", "foo foofo|o", "normal", "bar"],
  ["|a\nb", "yyjVp", "a\n|a", "normal", ["b", "lines"]],
  ["|a\nbcd", "yyjlvp", "a\nb\n|a\nd", "normal", "c"],
  ["|foo\nb", "yiwjVp", "foo\n|foo", "normal", ["b", "lines"]],
  ["|abc", "vp", "|abc", "visual"],
  // repeat
  ["|abcd", "x.", "|cd", "normal", "b"],
  ["|abcdef", "2x.", "|ef", "normal", "cd"],
  ["|abcdef", "x3.", "|ef", "normal", "bcd"],
  ["|abcdefgh", "x3..", "|h", "normal", "efg"],
  ["|a b c", "daw.", "|c", "normal", "b "],
  ["|a b c d e f", "2dw.", "|e f", "normal", "c d "],
  ["|foo bar", "ciw{x}<Esc>w.", "x |x", "normal", "bar"],
  ["|foo bar", "s{x}<Esc>w.", "xoo |xar", "normal", "b"],
  ["|a\nb", "A{;}<Esc>j.", "a;\nb|;"],
  ["|a", "o{b}<Esc>.", "a\nb\n|b"],
  ["|foo bar", "ciw{x}<Esc>w.u", "x |bar"],
  ["|foo bar", "ciw{x}<Esc>w.u<C-r>", "x |x"],
  ["|a,b,c", "dt,l.", ",|,c", "normal", "b"],
  ["|abc", "rxl.", "x|xc"],
  ["|a\nb\nc", "J.", "a b| c"],
  ["|a\nb", ">>j.", "  a\n  |b"],
  ["|ab", "xp.", "ba|a", "normal", "a"],
  ["|a \"b\" c", "ci\"{x}<Esc>0D.", "|", "normal", "a \"x\" c"],
  ["|abcdef", "vld.", "|ef", "normal", "cd"],
  ["|abcdef", "vlc{x}<Esc>l.", "x|xef", "normal", "cd"],
  ["|abcdef", "vlUll.", "AB|CDef"],
  ["|abcd\nef", "vlldj.", "d\n|", "normal", "ef"],
  ["|abc\n\nd", "vldj.", "c\n|\nd", "normal", "ab"],
  ["|abcdef", "vld.u", "|cdef"],
  ["|ab\ncd\nef\ngh", "vjd.", "|\ngh", "normal", "d\nef"],
  ["|a\nb\nc", "Vd.", "|c", "normal", ["b", "lines"]],
  ["|a\nb\nc\nd\ne", "Vjd.", "|e", "normal", ["c\nd", "lines"]],
  ["|a\nb\nc", "Vjdu2j.", "a\n|b", "normal", ["c", "lines"]],
  ["|abc", "xu.", "|bc", "normal", "a"],
  ["|abc", "xu<C-r>.", "|c", "normal", "b"],
  ["|abc def", "xwyw0.", "|c def", "normal", "b"],
  ["|abc", ".", "|abc"],
  ["|abc", "xd.", "|bc", "normal", "a"],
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
    expect(run("|abc", "dt").state.pending).toBe("dt");
  });

  it("keeps i and a pending after an operator and in visual mode, until Esc", () => {
    expect(run("|abc", "da").state.pending).toBe("da");
    expect(run("|abc", "2di").state.pending).toBe("2di");
    expect(run("|abc", "va").state.pending).toBe("a");
    expect(run("|abc", "da<Esc>").state).toMatchObject({ pending: "", mode: "normal" });
    expect(run("|abc", "va<Esc>").state).toMatchObject({ pending: "", mode: "visual" });
  });

  it.each(["daz", "di(", "dh", "yh", 'di"'])("leaves the register and the history alone when %s takes nothing", (keys) => {
    const { state } = run("|x\"\"", "x");
    const after = run('|""', keys, state);
    expect(show(after.buffer)).toBe('|""');
    expect(after.state.register).toEqual(state.register);
    expect(after.state.undo).toEqual(state.undo);
  });

  it("makes a change of a text object one undo step", () => {
    const { buffer, state } = run("foo b|ar baz", "ciw{x}<Esc>u");
    expect(show(buffer)).toBe("foo b|ar baz");
    expect(state.undo).toEqual([]);
  });

  it("waits for the character of f, t and r, until Esc or an arrow key", () => {
    expect(run("|abc", "f").state.pending).toBe("f");
    expect(run("|abc", "2dt").state.pending).toBe("2dt");
    expect(run("|abc", "3r").state.pending).toBe("3r");
    expect(run("|abc", "vr").state.pending).toBe("r");
    expect(run("|abc", "f<Esc>").state).toMatchObject({ pending: "", mode: "normal" });
    for (const keys of ["f<Right>", "r<Right>"]) {
      const { buffer, state } = run("|abl", keys);
      expect(show(buffer)).toBe("|abl");
      expect(state.pending).toBe("");
    }
  });

  it.each(["dfz", "d;", "9rx", "<<", "9f,"])("leaves the text, the register and the history alone when %s does nothing", (keys) => {
    const { state } = run("|xab", "x");
    const after = run("|ab", keys, state);
    expect(show(after.buffer)).toBe("|ab");
    expect(after.state.register).toEqual(state.register);
    expect(after.state.undo).toEqual(state.undo);
  });

  it.each(["rx", "2~", "J", ">>", ">ip", "vlrx", "vlU", "VjJ", "Vj2>", "vlp", "Vjp"])("makes %s one undo step", (keys) => {
    const state: EditorState = { ...initial(), mode: "normal", register: { text: "z", linewise: false } };
    const changed = run("|ab\ncd\n\ne", keys, state);
    expect(changed.buffer.text).not.toBe("ab\ncd\n\ne");
    expect(changed.state.undo).toHaveLength(1);
    expect(run(show(changed.buffer), "u", changed.state).buffer.text).toBe("ab\ncd\n\ne");
  });

  it.each(["rx", "~", "J", ">>", ">ip", "vrx", "vU", "V>", "VJ", "vP"])("keeps the register when %s edits", (keys) => {
    const register = { text: "z", linewise: false };
    const { buffer, state } = run("|ab\ncd\n\ne", keys, { ...initial(), mode: "normal", register });
    expect(buffer.text).not.toBe("ab\ncd\n\ne");
    expect(state.register).toEqual(register);
  });

  it("indents each line of a paragraph", () => {
    expect(show(run("a\n|b\n\nc", ">ip").buffer)).toBe("  |a\n  b\n\nc");
  });

  it("repeats a change with its typed text as one undo step", () => {
    const { state } = run("|foo bar", "ciw{x}<Esc>w.");
    expect(state.undo).toHaveLength(2);
    expect(state.last).toEqual({ keys: "ciw", insert: "x" });
    expect(state.recording).toBeUndefined();
  });

  it("repeats nothing after an insert that also changed the text elsewhere", () => {
    const { buffer, state } = run("a|bc", "xi");
    const esc = press(event({ key: "Escape" }), { text: `x${buffer.text}`, caret: 1 }, state);
    expect(esc.state.last).toBeUndefined();
    expect(run(show(esc.buffer), ".", esc.state).buffer.text).toBe("xac");
  });

  it("keeps the older change when the focus comes back during a change", () => {
    const { buffer, state } = run("|abc def", "xciw");
    const focused = refocus(state, buffer);
    expect(focused.recording).toBeUndefined();
    expect(show(run(show(buffer), "{new}<Esc>.", focused).buffer)).toBe("ne| def");
  });

  it("only handles Esc and ⌃[ in insert mode", () => {
    const state = initial();
    expect(press(event({ key: "x" }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Enter" }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Escape" }), parse("a|b"), state).handled).toBe(true);
    expect(press(event({ key: "[", ctrlKey: true }), parse("a|b"), state).handled).toBe(true);
    expect(press(event({ key: "[" }), parse("a|b"), state).handled).toBe(false);
    for (const other of ["metaKey", "altKey", "shiftKey"]) {
      expect(press(event({ key: "[", ctrlKey: true, [other]: true }), parse("a|b"), state).handled, other).toBe(false);
    }
  });

  it("leaves on Esc or ⌃[ and sends on ⏎ in normal mode", () => {
    const state: EditorState = { ...initial(), mode: "normal" };
    expect(press(event({ key: "Escape" }), parse("a|b"), state)).toMatchObject({ handled: true, leave: true });
    expect(press(event({ key: "[", ctrlKey: true }), parse("a|b"), state)).toMatchObject({ handled: true, leave: true });
    expect(press(event({ key: "Enter" }), parse("a|b"), state)).toMatchObject({ handled: true, send: true });
    expect(press(event({ key: "Enter" }), parse("a|b"), { ...state, mode: "visual" }).send).toBeUndefined();
  });

  it("lets keys with ⌘, ⌃ or ⌥ through, except ⌃[ and ⌃r in normal mode", () => {
    const state: EditorState = { ...initial(), mode: "normal" };
    expect(press(event({ key: "k", metaKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "Enter", metaKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "x", altKey: true }), parse("a|b"), state).handled).toBe(false);
    expect(press(event({ key: "r", ctrlKey: true }), parse("a|b"), state).handled).toBe(true);
    expect(press(event({ key: "r", ctrlKey: true }), parse("a|b"), { ...state, mode: "visual" }).handled).toBe(false);
    expect(press(event({ key: "[", ctrlKey: true }), parse("a|b"), state).handled).toBe(true);
    expect(press(event({ key: "[", ctrlKey: true, metaKey: true }), parse("a|b"), state).handled).toBe(false);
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
