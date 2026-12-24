import { expect, it } from "vitest";
import { arrangement, draftTab, focusOf, isCurrent, keptViews, kindOf, returnTo, taskTab, terminalTab, type View } from "./content";

it("opens the built-in presets on one tab of the focused task, on its chat or its changes", () => {
  expect(arrangement("Default", "task:a", "session:s1")).toEqual({
    tabs: [{ id: "task:a", kind: "task", params: { task: "task:a", view: { kind: "session", addr: "session:s1" } } }],
    sidebar: true,
    inspector: true,
  });
  expect(arrangement("Default", "task:a", null).tabs[0].params.view).toEqual({ kind: "new" });
  expect(arrangement("Review", "task:a", "session:s1").tabs).toEqual([{ id: "task:a", kind: "task", params: { task: "task:a", view: { kind: "diff" } } }]);
  expect(arrangement("Wide diff", "task:a", "session:s1")).toMatchObject({ tabs: [{ id: "task:a", params: { view: { kind: "diff" } } }], sidebar: false, inspector: false });
  expect(arrangement("Focus", null, null)).toEqual({ tabs: [], sidebar: true, inspector: false });
  expect(arrangement("unknown", "task:a", "session:s1")).toEqual(arrangement("Default", "task:a", "session:s1"));
});

it("keys a task's tab on the task whatever it shows", () => {
  const tab = taskTab("task:a", { kind: "artifact", addr: "artifact:a/plan.md" });
  expect(tab.id).toBe("task:a");
  expect(kindOf(tab.id)).toBe("task");
  expect(kindOf("task:a/pr1")).toBe("task");
});

it("focuses the node a task's tab shows, else its task, and nothing for a tool panel", () => {
  expect(focusOf("task:a", { task: "task:a", view: { kind: "session", addr: "session:s1" } })).toBe("session:s1");
  expect(focusOf("task:a", { task: "task:a", view: { kind: "artifact", addr: "artifact:a/plan.md" } })).toBe("artifact:a/plan.md");
  expect(focusOf("task:a", { task: "task:a", view: { kind: "terminal", addr: "terminal:3f9a1c2e" } })).toBe("terminal:3f9a1c2e");
  expect(focusOf("task:a", { task: "task:a", view: { kind: "diff", file: "x.go", at: 1 } })).toBe("task:a");
  expect(focusOf("task:a", { task: "task:a", view: { kind: "new" } })).toBe("task:a");
  const terminal = terminalTab("terminal:9f8e7d6c");
  expect(focusOf(terminal.id, terminal.params)).toBe("terminal:9f8e7d6c");
  expect(focusOf("theme", { slot: "center" } as never)).toBeNull();
  expect(kindOf("plugins")).toBeNull();
  expect(kindOf("session")).toBeNull();
  expect(kindOf("session:s1")).toBeNull();
  expect(focusOf("artifacts", undefined)).toBeNull();
});

it("treats layouts saved before task tabs as outdated", () => {
  expect(isCurrent({ grid: {}, panels: { tasks: {} } })).toBe(false);
  expect(isCurrent(null)).toBe(false);
  expect(isCurrent({ version: 3, dock: {}, chrome: {}, right: [] })).toBe(false);
  expect(isCurrent({ version: 4, dock: {}, chrome: {}, right: [] })).toBe(true);
});

it("keys a draft tab on its project and focuses the project", () => {
  const tab = draftTab("project:api");
  expect(tab).toEqual({ id: "draft:project:api", kind: "draft", params: { task: "project:api" } });
  expect(kindOf(tab.id)).toBe("draft");
  expect(focusOf(tab.id, tab.params)).toBe("project:api");
});

it("keeps a task's last chat and last document mounted behind the view it shows, without moving them", () => {
  const chat: View = { kind: "session", addr: "session:s1" };
  const plan: View = { kind: "artifact", addr: "artifact:a/plan.md" };
  const mockup: View = { kind: "artifact", addr: "artifact:a/mockup.html" };
  const changes: View = { kind: "diff", file: "api.go", at: 2 };
  const other: View = { kind: "session", addr: "session:s2" };
  const term: View = { kind: "terminal", addr: "terminal:t1" };

  let kept = keptViews([], chat);
  expect(kept).toEqual([chat]);
  kept = keptViews(kept, plan);
  expect(kept).toEqual([chat, plan]);
  kept = keptViews(kept, chat);
  expect(kept).toEqual([chat, plan]);
  kept = keptViews(kept, mockup);
  expect(kept).toEqual([chat, mockup]);
  kept = keptViews(kept, changes);
  expect(kept).toEqual([chat, changes]);
  kept = keptViews(kept, { kind: "diff" });
  expect(kept).toEqual([chat, { kind: "diff" }]);
  kept = keptViews(kept, other);
  expect(kept).toEqual([{ kind: "diff" }, other]);
  kept = keptViews(kept, term);
  expect(kept).toEqual([{ kind: "diff" }, other, term]);
  kept = keptViews(kept, { kind: "new" });
  expect(kept).toEqual([{ kind: "diff" }, { kind: "new" }]);
});

it("goes back to the session a view was opened from, else its task's most recent one, else nowhere", () => {
  const session = (id: string) => ({ addr: `session:${id}`, kind: "session", title: id, status: "running" });
  const task = (id: string, ...sessions: string[]) => ({ addr: `task:${id}`, kind: "task", title: id, children: [], sessions: sessions.map(session) });
  const items = [task("a", "s1", "s2"), task("a/pr1", "s3"), task("none")];
  const to = (addr: string | null, from?: { task: string; session: string }) => returnTo(items, addr, from)?.session.addr;

  expect(to("task:a", { task: "task:a", session: "session:s1" })).toBe("session:s1");
  expect(returnTo(items, "task:a", { task: "task:a/pr1", session: "session:s3" })).toMatchObject({ task: "task:a/pr1", session: { addr: "session:s3" } });
  expect(to("task:a")).toBe("session:s2");
  expect(to("task:a", { task: "task:a", session: "session:gone" })).toBe("session:s2");
  expect(to("task:none")).toBeUndefined();
  expect(to(null)).toBeUndefined();
});
