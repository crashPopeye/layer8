import { expect, test } from "vitest";
import { closedStack, othersOf, rightOf } from "./tabs";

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
