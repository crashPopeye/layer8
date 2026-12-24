import { afterEach, beforeEach, expect, it } from "vitest";
import type { DiffFile } from "./model";
import { readSelection } from "./selection";

const files: DiffFile[] = [
  {
    path: "a.go",
    status: "modified",
    added: 2,
    deleted: 1,
    hunks: [
      {
        header: "@@ a",
        oldStart: 1,
        newStart: 1,
        lines: [
          { kind: "ctx", old: 1, new: 1, text: "package a" },
          { kind: "del", old: 2, text: "\treturn 500" },
          { kind: "add", new: 2, text: "\treturn 503" },
          { kind: "add", new: 3, text: "" },
          { kind: "add", new: 4, text: "end" },
        ],
      },
    ],
  },
  { path: "b.go", status: "added", added: 1, deleted: 0, hunks: [{ header: "@@ b", oldStart: 0, newStart: 1, lines: [{ kind: "add", new: 1, text: "package b" }] }] },
];

const cell = (file: number, index: number, col = "") => {
  const text = files[file].hunks[0].lines[index].text;
  const attr = col && ` data-col="${col}"`;
  return `<td${attr} class="n">${index}</td><td${attr}><span class="sign">+</span><span data-code="${index}"><span>${text.slice(0, 3)}</span><span>${text.slice(3)}</span></span></td>`;
};
const thread = "<tr class='thread'><td>Name it Serve</td></tr>";

let root: HTMLElement;
const rect = { bottom: 20, left: 10 } as DOMRect;

beforeEach(() => {
  Range.prototype.getBoundingClientRect = () => rect;
  root = document.body.appendChild(document.createElement("div"));
});
afterEach(() => root.remove());

function unified() {
  const rows = [0, 1, 2, 3, 4].map((i) => `<tr class="r${i}">${cell(0, i)}</tr>${i === 2 ? thread : ""}`).join("");
  root.innerHTML =
    `<section id="diff-a.go"><table><tbody><tr class="hunk"><td>@@ a</td></tr>${rows}</tbody></table></section>` +
    `<section id="diff-b.go"><table><tbody><tr>${cell(1, 0)}</tr></tbody></table></section>`;
}

function split() {
  root.innerHTML =
    `<section id="diff-a.go"><table><tbody><tr>${cell(0, 0, "left")}${cell(0, 0, "right")}</tr>` +
    `<tr>${cell(0, 1, "left")}${cell(0, 2, "right")}</tr>` +
    `<tr><td data-col="left"></td><td data-col="left"></td>${cell(0, 3, "right")}</tr></tbody></table></section>`;
}

type Point = [Node, number];

/** The point before a character of a code span. */
function at(selector: string, offset: number): Point {
  const [head, tail] = root.querySelector(selector)!.childNodes;
  const node = offset < 3 || !tail.firstChild ? head : tail;
  return node.firstChild ? [node.firstChild, node === head ? offset : offset - 3] : [node, 0];
}
const textIn = (selector: string): Point => [root.querySelector(selector)!.firstChild!, 0];

function select(anchor: Point, focus: Point) {
  getSelection()!.setBaseAndExtent(...anchor, ...focus);
  return readSelection(root, files);
}

const row = (i: number) => `.r${i} [data-code]`;

it("reads part of a line, in both directions", () => {
  unified();
  const want = { place: { path: "a.go", side: "new", line: 2, lineEnd: 2, col: 9, colEnd: 11, quote: "503" }, rect };
  expect(select(at(row(2), 8), at(row(2), 11))).toEqual(want);
  expect(select(at(row(2), 11), at(row(2), 8))).toEqual(want);
});

it("keeps blank lines and indentation, and leaves threads out", () => {
  unified();
  expect(select(at(row(2), 0), at(row(4), 3))?.place).toEqual({ path: "a.go", side: "new", line: 2, lineEnd: 4, quote: "\treturn 503\n\nend" });
});

it("goes from a deleted line to an added one", () => {
  unified();
  expect(select(at(row(1), 0), at(row(2), 11))?.place).toEqual({ path: "a.go", side: "old", line: 2, sideEnd: "new", lineEnd: 2, quote: "-\treturn 500\n+\treturn 503" });
});

it("takes whole lines when it ends in a line number, a hunk header or a thread", () => {
  unified();
  expect(select(textIn(".hunk td"), textIn(".r1 .n"))?.place).toEqual({ path: "a.go", side: "new", line: 1, lineEnd: 1, quote: "package a" });
  expect(select(at(row(2), 0), textIn(".thread td"))?.place.quote).toBe("\treturn 503");
  expect(select(textIn(".thread td"), at(row(4), 2))?.place).toEqual({ path: "a.go", side: "new", line: 4, lineEnd: 4, col: 1, colEnd: 2, quote: "en" });
});

it("leaves out the next line a triple click ends on, and a line selected from its end", () => {
  unified();
  expect(select(at(row(0), 0), at(row(1), 0))?.place.quote).toBe("package a");
  expect(select(at(row(0), 9), at(row(1), 11))?.place).toEqual({ path: "a.go", side: "old", line: 2, lineEnd: 2, quote: "\treturn 500" });
});

it("stays in the column it starts in", () => {
  split();
  const [left, right] = ["left", "right"].map((c) => [...root.querySelectorAll(`[data-col=${c}] [data-code]`)]);
  const start = (el: Element): Point => [el, 0];
  const end = (el: Element): Point => [el, el.childNodes.length];
  expect(select(start(left[0]), end(left[1]))?.place).toMatchObject({ side: "old", line: 1, lineEnd: 2, quote: "package a\n\treturn 500" });
  expect(select(start(right[0]), end(right[1]))?.place).toMatchObject({ side: "new", line: 1, lineEnd: 2, quote: "package a\n\treturn 503" });
  expect(select(end(right[1]), start(right[0]))?.place).toMatchObject({ side: "new", line: 1, lineEnd: 2, quote: "package a\n\treturn 503" });
});

it("gives nothing for an empty selection, one outside code or one over two files", () => {
  unified();
  expect(select(at(row(0), 2), at(row(0), 2))).toBeNull();
  expect(select(textIn(".hunk td"), textIn(".r0 .n"))).toBeNull();
  expect(select(at(row(0), 0), at("#diff-b\\.go [data-code]", 4))).toBeNull();
});
