// @vitest-environment node
import { expect, it } from "vitest";
import { cached, highlight, type Tokens } from "./highlight";
import { textOf, type DiffFile, type Line } from "./model";

function fileOf(path: string, lines: Line[]): DiffFile {
  return { path, status: "modified", added: 0, deleted: 0, hunks: [{ header: "@@", oldStart: 1, newStart: 1, lines }] };
}

const joined = (tokens: Tokens, line: Line) => tokens.get(line)!.map((t) => t.text).join("");
const colors = (tokens: Tokens, line: Line) => tokens.get(line)!.map((t) => t.style?.["--shiki-dark"]);

it("keeps every line's text, with tabs, blank lines and carriage returns", async () => {
  const lines: Line[] = [
    { kind: "ctx", old: 1, new: 1, text: "func main() {\r" },
    { kind: "del", old: 2, text: "\t\tx := 1  \r" },
    { kind: "add", new: 2, text: "\t\tx := 2" },
    { kind: "ctx", old: 3, new: 3, text: "" },
    { kind: "ctx", old: 4, new: 4, text: "}" },
  ];
  const file = fileOf("main.go", lines);
  const tokens = await highlight(file, "go");
  for (const line of lines) expect(joined(tokens, line)).toBe(textOf(line));
  expect(cached(file, "go")).toEqual(tokens);
});

it("does not let a deleted comment opening color the added lines", async () => {
  const added: Line = { kind: "add", new: 1, text: "var x = 1" };
  const alone = await highlight(fileOf("a.go", [added]), "go");
  const mixed = await highlight(fileOf("a.go", [{ kind: "del", old: 1, text: "/* var x = 1" }, added]), "go");
  expect(colors(mixed, added)).toEqual(colors(alone, added));
});

it("leaves an unknown language plain", async () => {
  expect((await highlight(fileOf("a.zzz", [{ kind: "add", new: 1, text: "hello" }]), "zzz")).size).toBe(0);
});
