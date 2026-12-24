import { afterEach, expect, it, vi } from "vitest";
import { getFocus, sessionOf, setFocus, taskOf } from "./focus";
import { mockClient } from "./mock";
import { applyUi } from "./ui";

it("moves focus on a ui focus command", () => {
  const client = mockClient();
  applyUi({ verb: "focus", addr: "task:eng-482" }, client);
  expect(getFocus()).toBe("task:eng-482");
});

it("focuses a session together with its task", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "T", slug: "t" } },
    { target: "task:t", action: "start-session", args: { title: "S" } },
  ]);
  const [session] = (await client.getNode("task:t")).children;
  applyUi({ verb: "focus", addr: session.addr }, client);
  await vi.waitFor(() => expect(getFocus()).toBe(session.addr));
  expect(taskOf(session.addr)).toBe("task:t");
});

afterEach(() => setFocus("app"));

it("knows the task of a task, an artifact and a focused session", () => {
  setFocus("session:9c41", "task:eng-1");
  expect(taskOf("task:eng-1/pr2")).toBe("task:eng-1/pr2");
  expect(taskOf("artifact:eng-2/plan.md")).toBe("task:eng-2");
  expect(taskOf("session:9c41")).toBe("task:eng-1");
  expect(taskOf("session:unknown")).toBeNull();
  expect(taskOf("project:api")).toBeNull();
});

it("remembers the session while artifacts of its task tree are open", () => {
  setFocus("session:9c41", "task:eng-1/pr2");
  expect(sessionOf(getFocus())).toBe("session:9c41");
  setFocus("artifact:eng-1/plan.md");
  setFocus("artifact:eng-1/review.md");
  expect(sessionOf(getFocus())).toBe("session:9c41");
});

it.each(["task:eng-1", "artifact:eng-2/plan.md"])("forgets the session once %s is focused", (addr) => {
  setFocus("session:9c41", "task:eng-1");
  setFocus(addr);
  expect(sessionOf(getFocus())).toBeNull();
  setFocus("artifact:eng-1/plan.md");
  expect(sessionOf(getFocus())).toBeNull();
});
