import { expect, it } from "vitest";
import { arrangement, draftTab, focusOf, isCurrent, kindOf } from "./content";

it("builds the built-in presets around the focused task's session", () => {
  expect(arrangement("Default", "task:a", "session:s1")).toEqual({
    tabs: [{ id: "session:s1", kind: "session", params: { task: "task:a" } }],
    sidebar: true,
    inspector: true,
  });
  expect(arrangement("Review", "task:a", null).tabs.map((t) => t.id)).toEqual(["new:task:a", "diff:task:a"]);
  expect(arrangement("Wide diff", "task:a", "session:s1")).toMatchObject({ tabs: [{ id: "diff:task:a" }], sidebar: false, inspector: false });
  expect(arrangement("Focus", null, null)).toEqual({ tabs: [], sidebar: true, inspector: false });
  expect(arrangement("unknown", "task:a", "session:s1")).toEqual(arrangement("Default", "task:a", "session:s1"));
});

it("focuses the session or artifact of a tab, else its task, and nothing for a tool panel", () => {
  expect(focusOf("session:s1", { task: "task:a" })).toBe("session:s1");
  expect(focusOf("artifact:a/plan.md", { task: "task:a" })).toBe("artifact:a/plan.md");
  expect(focusOf("diff:task:a", { task: "task:a", file: "x.go" })).toBe("task:a");
  expect(focusOf("new:task:a", { task: "task:a" })).toBe("task:a");
  expect(focusOf("terminal:3f9a1c2e", { task: "task:a" })).toBe("terminal:3f9a1c2e");
  expect(focusOf("theme", { slot: "center" } as never)).toBeNull();
  expect(kindOf("plugins")).toBeNull();
  expect(kindOf("session")).toBeNull();
  expect(kindOf("artifacts")).toBeNull();
  expect(focusOf("artifacts", undefined)).toBeNull();
});

it("treats layouts saved before the right grid as outdated", () => {
  expect(isCurrent({ grid: {}, panels: { tasks: {} } })).toBe(false);
  expect(isCurrent(null)).toBe(false);
  expect(isCurrent({ version: 2, dock: {}, chrome: {} })).toBe(false);
  expect(isCurrent({ version: 3, dock: {}, chrome: {}, right: [] })).toBe(true);
});

it("keys a draft tab on its project and focuses the project", () => {
  const tab = draftTab("project:api");
  expect(tab).toEqual({ id: "draft:project:api", kind: "draft", params: { task: "project:api" } });
  expect(kindOf(tab.id)).toBe("draft");
  expect(focusOf(tab.id, tab.params)).toBe("project:api");
});
