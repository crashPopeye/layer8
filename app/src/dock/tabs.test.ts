import { expect, test } from "vitest";
import { closedStack, dropAt, othersOf, rightOf, stripDrop, stripOf, stripPoint, zoneAt } from "./tabs";

const tab = (id: string, task = "task:eng-1") => ({ id, component: id.split(":")[0], tabComponent: "node", params: { task } });

test("closed tabs come back newest first, with their params", () => {
  const s = closedStack();
  s.push(tab("artifact:eng-1/plan.md"));
  s.push(tab("diff:task:eng-1"));
  expect(s.pop()).toEqual(tab("diff:task:eng-1"));
  expect(s.pop()?.id).toBe("artifact:eng-1/plan.md");
  expect(s.pop()).toBeUndefined();
});

test("a tab closed twice is reopened once, from its latest close", () => {
  const s = closedStack();
  s.push(tab("session:9c41", "task:old"));
  s.push(tab("terminal:3f9a"));
  s.push(tab("session:9c41", "task:eng-1"));
  expect(s.pop()).toEqual(tab("session:9c41", "task:eng-1"));
  expect(s.pop()?.id).toBe("terminal:3f9a");
  expect(s.pop()).toBeUndefined();
});

test("the stack forgets the oldest beyond its limit", () => {
  const s = closedStack(2);
  ["a:1", "a:2", "a:3"].forEach((id) => s.push(tab(id)));
  expect([s.pop()?.id, s.pop()?.id, s.pop()]).toEqual(["a:3", "a:2", undefined]);
});

test("close others and close to the right", () => {
  const ids = ["session:9c41", "artifact:eng-1/plan.md", "diff:task:eng-1"];
  expect(othersOf(ids, "artifact:eng-1/plan.md")).toEqual(["session:9c41", "diff:task:eng-1"]);
  expect(rightOf(ids, "session:9c41")).toEqual(["artifact:eng-1/plan.md", "diff:task:eng-1"]);
  expect(rightOf(ids, "diff:task:eng-1")).toEqual([]);
  expect(rightOf(ids, "theme")).toEqual([]);
});

const panes = [
  { id: "1", panels: ["session:9c41", "artifact:eng-1/plan.md"], shown: "artifact:eng-1/plan.md" },
  { id: "2", panels: ["diff:task:eng-1", "terminal:3f9a"], shown: "diff:task:eng-1" },
];

test("the strip lists tabs pane by pane, telling the focused tab from those other panes show", () => {
  expect(stripOf(panes, "diff:task:eng-1")).toEqual([
    { id: "session:9c41", group: "1", state: "hidden" },
    { id: "artifact:eng-1/plan.md", group: "1", state: "visible" },
    { id: "diff:task:eng-1", group: "2", state: "active" },
    { id: "terminal:3f9a", group: "2", state: "hidden" },
  ]);
});

test("a dropped tab goes beside its target, in the target's pane", () => {
  expect(dropAt(panes, "session:9c41", "artifact:eng-1/plan.md", true)).toEqual({ group: "1", index: 1 });
  expect(dropAt(panes, "artifact:eng-1/plan.md", "session:9c41", false)).toEqual({ group: "1", index: 0 });
  expect(dropAt(panes, "session:9c41", "terminal:3f9a", false)).toEqual({ group: "2", index: 1 });
  expect(dropAt(panes, "session:9c41", "terminal:3f9a", true)).toEqual({ group: "2", index: 2 });
});

test("stripDrop appends past the last tab of the last pane, and equals dropAt over a tab", () => {
  const groups = [
    { id: "1", panels: ["session:9c41", "diff:task:eng-1"] },
    { id: "2", panels: ["artifact:eng-1/plan.md"] },
  ];
  expect(stripDrop(groups, "pr", null, false)).toEqual({ group: "2", index: 1 });
  expect(stripDrop(groups, "artifact:eng-1/plan.md", null, false)).toEqual({ group: "2", index: 0 });
  expect(stripDrop(groups, "pr", "diff:task:eng-1", true)).toEqual(dropAt(groups, "pr", "diff:task:eng-1", true));
});

test("stripPoint names the tab under x and its half, or none past the last tab", () => {
  const tabs = [
    { id: "session:9c41", left: 0, right: 100 },
    { id: "diff:task:eng-1", left: 100, right: 200 },
  ];
  expect(stripPoint(tabs, 30)).toEqual({ over: "session:9c41", after: false });
  expect(stripPoint(tabs, 160)).toEqual({ over: "diff:task:eng-1", after: true });
  expect(stripPoint(tabs, 250)).toEqual({ over: null, after: false });
});

test("zoneAt puts the lower 35% of a pane, its edge excluded, in the bottom zone", () => {
  expect(zoneAt(0, 400, 300)).toBe("bottom");
  expect(zoneAt(0, 400, 100)).toBe("center");
  expect(zoneAt(0, 400, 260)).toBe("center");
});
