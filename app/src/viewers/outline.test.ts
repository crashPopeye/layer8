import { expect, it } from "vitest";
import { outline } from "./outline";

it("lists headings with their level, plain text and line, skipping code fences", () => {
  const md = [
    "# Plan: rate-limit **uploads**",
    "",
    "## Store `bucket` ##",
    "```sh",
    "# not a heading",
    "````",
    "~~~",
    "## [Docs](https://example.com)",
    "~~~",
    "#nospace",
    "### Docs",
  ].join("\n");
  expect(outline(md)).toEqual([
    { level: 1, text: "Plan: rate-limit uploads", line: 1 },
    { level: 2, text: "Store bucket", line: 3 },
    { level: 3, text: "Docs", line: 11 },
  ]);
});
