import { expect, it } from "vitest";
import { anchorOf, keepFiles, linesOf, paint, placeOf, quoteOf, type Diff, type DiffFile, type Line, type Place } from "./model";

const ctx: Line = { kind: "ctx", old: 4, new: 5, text: "a" };
const del: Line = { kind: "del", old: 5, text: "b" };
const add: Line = { kind: "add", new: 6, text: "c" };

it("anchors deleted lines in the base and the rest in the current file", () => {
  expect(anchorOf(del)).toEqual({ side: "old", line: 5 });
  expect(anchorOf(add)).toEqual({ side: "new", line: 6 });
  expect(anchorOf(ctx)).toEqual({ side: "new", line: 5 });
});

it("keeps the file objects a new read did not change", () => {
  const fileOf = (path: string, text: string): DiffFile => ({
    path,
    status: "modified",
    added: 1,
    deleted: 0,
    hunks: [{ header: "@@", oldStart: 1, newStart: 1, lines: [{ kind: "add", new: 1, text }] }],
  });
  const diffOf = (...files: DiffFile[]): Diff => ({ mode: "all", base: "main", added: 2, deleted: 0, files });
  const before = diffOf(fileOf("a.go", "a"), fileOf("b.go", "b"));

  const after = keepFiles(before, diffOf(fileOf("a.go", "a"), fileOf("b.go", "changed")));

  expect(after.files[0]).toBe(before.files[0]);
  expect(after.files[1].hunks[0].lines[0].text).toBe("changed");
});

const code: Line[] = [
  { kind: "ctx", old: 40, new: 40, text: "if full {" },
  { kind: "del", old: 41, text: "\tw.WriteHeader(500)" },
  { kind: "add", new: 41, text: "" },
  { kind: "add", new: 42, text: "\tw.WriteHeader(503)\r" },
  { kind: "ctx", old: 42, new: 43, text: "}" },
];
const file: DiffFile = { path: "limit.go", status: "modified", added: 2, deleted: 1, hunks: [{ header: "@@", oldStart: 40, newStart: 40, lines: code }] };
const [open, deleted, blank, added, close] = code;

it.each<[string, Line[], number, number, Omit<Place, "path">]>([
  ["a word", [added], 15, 18, { side: "new", line: 42, lineEnd: 42, col: 16, colEnd: 18, quote: "503" }],
  ["a whole line", [added], 0, 19, { side: "new", line: 42, lineEnd: 42, quote: "\tw.WriteHeader(503)" }],
  ["current lines around a blank one", [open, blank, added], 3, 2, { side: "new", line: 40, lineEnd: 42, col: 4, colEnd: 2, quote: "full {\n\n\tw" }],
  ["base lines", [deleted, close], 0, 1, { side: "old", line: 41, lineEnd: 42, quote: "\tw.WriteHeader(500)\n}" }],
  [
    "deleted and added lines",
    [deleted, blank, added, close],
    1,
    1,
    { side: "old", line: 41, sideEnd: "new", lineEnd: 43, quote: "-w.WriteHeader(500)\n+\n+\tw.WriteHeader(503)\n }", col: 2, colEnd: 1 },
  ],
])("places %s and finds it again", (_, lines, from, to, want) => {
  const place = placeOf("limit.go", lines, from, to);
  expect(place).toEqual({ path: "limit.go", ...want });
  expect(linesOf(file, place)).toEqual(lines);
  expect(quoteOf(linesOf(file, place), place)).toBe(want.quote);
});

it("covers no line when the start of a range over both sides left the diff", () => {
  expect(linesOf(file, { side: "old", line: 7, sideEnd: "new", lineEnd: 42 })).toEqual([]);
});

it("paints spans across tokens without changing the text", () => {
  const tokens = [{ text: "return ", style: { color: "red" } }, { text: "limit" }, { text: "(503)" }];
  const painted = paint(tokens, [
    { from: 3, to: 9, className: "a" },
    { from: 8, to: 12, className: "b" },
    { from: 8, to: 12, className: "b" },
  ]);
  expect(painted).toEqual([
    { text: "ret", style: { color: "red" } },
    { text: "urn ", style: { color: "red" }, className: "a" },
    { text: "l", className: "a" },
    { text: "i", className: "a b" },
    { text: "mit", className: "b" },
    { text: "(503)" },
  ]);
  expect(painted.map((t) => t.text).join("")).toBe("return limit(503)");
});
