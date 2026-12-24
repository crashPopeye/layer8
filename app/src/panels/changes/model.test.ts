import { expect, it } from "vitest";
import { anchorOf, keepFiles, rowAnchors, splitRows, type Diff, type DiffFile, type Line } from "./model";

const ctx: Line = { kind: "ctx", old: 4, new: 5, text: "a" };
const del: Line = { kind: "del", old: 5, text: "b" };
const add: Line = { kind: "add", new: 6, text: "c" };

it("anchors deleted lines in the base and the rest in the current file", () => {
  expect(anchorOf(del)).toEqual({ side: "old", line: 5 });
  expect(anchorOf(add)).toEqual({ side: "new", line: 6 });
  expect(anchorOf(ctx)).toEqual({ side: "new", line: 5 });
});

it("gives a context row one anchor and a changed row one per side", () => {
  const [same, changed] = splitRows([ctx, del, add]);
  expect(rowAnchors(same)).toEqual([{ side: "new", line: 5 }]);
  expect(rowAnchors(changed)).toEqual([
    { side: "old", line: 5 },
    { side: "new", line: 6 },
  ]);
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
