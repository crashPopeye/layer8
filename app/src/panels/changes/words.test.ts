import { expect, it } from "vitest";
import { changedWords } from "./words";

/** The changed parts of both lines, as text. */
function changed(before: string, after: string) {
  const spans = changedWords(before, after);
  return [spans.before.map((s) => before.slice(s.from, s.to)), spans.after.map((s) => after.slice(s.from, s.to))];
}

it("marks only the words that changed", () => {
  expect(changedWords("w.WriteHeader(500)", "w.WriteHeader(503)")).toEqual({
    before: [{ from: 14, to: 17, className: "changed-del" }],
    after: [{ from: 14, to: 17, className: "changed-add" }],
  });
});

it("marks nothing in a rewritten line or in identical lines", () => {
  expect(changed("return nil", 'log.Printf("x")')).toEqual([[], []]);
  expect(changed("return nil", "return nil")).toEqual([[], []]);
});

it("marks an insertion on the new line only", () => {
  expect(changed("run(ctx)", "run(ctx, id)")).toEqual([[], [", id"]]);
});

it("marks a changed indentation", () => {
  expect(changed("\treturn nil", "\t\treturn nil")).toEqual([["\t"], ["\t\t"]]);
});

it("joins changed words across a lone space but not across a common word", () => {
  expect(changed("const old name = load(file)", "const new title = load(path)")).toEqual([
    ["old name", "file"],
    ["new title", "path"],
  ]);
});

it("marks nothing when the lines have too many words to compare", () => {
  const long = "a ".repeat(150);
  expect(changed(`${long}x`, `${long}y`)).toEqual([[], []]);
});

it("keeps non-ASCII characters whole", () => {
  expect(changed('say("héllo 👋")', 'say("héllo 🚀")')).toEqual([["👋"], ["🚀"]]);
});
