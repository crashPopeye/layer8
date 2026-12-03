import { expect, it } from "vitest";
import { armedRows, stepRows, type Progress, type WorkflowField } from "./steps";

const T = "task:fix";

function run(status: WorkflowField["status"], step: number, current: Record<string, Progress> = { [T]: { state: "running", session: "s1", error: "" } }): WorkflowField {
  const names = ["research", "plan", "implement", "describe-pr"];
  return {
    name: "feature",
    task: T,
    step: names[step],
    status,
    autopilot: false,
    next: "",
    progress: current,
    steps: names.map((name, i) => ({
      name,
      skill: `layer8:${name}`,
      progress: i < step ? { [T]: { state: "done", session: `s${i}`, error: "" } } : i === step ? current : {},
    })),
  };
}

const marks = (wf: WorkflowField) => stepRows(wf, T).map((r) => r.mark);

it("marks each step by its place against the run's step and status", () => {
  expect(marks(run("running", 1))).toEqual(["done", "running", "next", "next"]);
  expect(marks(run("waiting", 1))).toEqual(["done", "done", "waiting", "next"]);
  expect(marks(run("done", 3))).toEqual(["done", "done", "done", "done"]);
  expect(marks(run("stopped", 1))).toEqual(["done", "stopped", "next", "next"]);
  expect(marks(run("running", 1, { [T]: { state: "failed", session: "s1", error: "boom" } }))).toEqual(["done", "failed", "next", "next"]);
});

it("links each step to this task's session", () => {
  const rows = stepRows(run("running", 1), T);
  expect(rows.map((r) => r.session)).toEqual(["session:s0", "session:s1", undefined, undefined]);
  expect(rows[0]).toMatchObject({ skill: "layer8:research" });
  expect(rows[0].fanout).toBeUndefined();
});

it("counts and lists the tasks of a fan-out step, with their sessions and errors", () => {
  const wf = run("running", 1, {
    "task:fix/pr1": { state: "done", session: "a", error: "" },
    "task:fix/pr2": { state: "failed", session: "b", error: "tests failed" },
    "task:fix/pr3": { state: "pending", session: "", error: "" },
  });
  expect(stepRows(wf, T)[1]).toEqual({ name: "plan", skill: "layer8:plan", model: undefined, mark: "running",
    fanout: {
      done: 1,
      total: 3,
      errors: ["tests failed"],
      tasks: [
        { addr: "task:fix/pr1", mark: "done", session: "session:a", error: "" },
        { addr: "task:fix/pr2", mark: "failed", session: "session:b", error: "tests failed" },
        { addr: "task:fix/pr3", mark: "next", session: undefined, error: "" },
      ],
    },
  });
  expect(stepRows(wf, "task:fix/pr2")[1]).toMatchObject({ mark: "failed", session: "session:b" });
});

it("lists an armed workflow's steps as next", () => {
  expect(armedRows([{ name: "implement", skill: "layer8:implement", model: "opus" }])).toEqual([
    { name: "implement", skill: "layer8:implement", model: "opus", mark: "next" },
  ]);
});
