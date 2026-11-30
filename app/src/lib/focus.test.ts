import { afterEach, expect, it, vi } from "vitest";
import { getFocus, setFocus, taskOf } from "./focus";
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
