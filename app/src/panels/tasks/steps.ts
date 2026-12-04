import type { Addr } from "@/lib/types";

/** The work of a step on one task. */
export interface Progress {
  state: string;
  session: string;
  error: string;
}

/** A workflow step as a workflow node lists it: a skill run in a session, or a task action run directly. */
export interface Step {
  name: string;
  skill?: string;
  action?: string;
  args?: Record<string, unknown>;
  harness?: string;
  model?: string;
  effort?: string;
  fanout?: string;
}

/** The `workflow` field of a task in a workflow run. */
export interface WorkflowField {
  name: string;
  task: Addr;
  step: string;
  status: "running" | "waiting" | "done" | "stopped";
  autopilot: boolean;
  next: string;
  progress: Record<Addr, Progress>;
  steps: (Step & { progress: Record<Addr, Progress> })[];
}

export type Mark = "done" | "running" | "waiting" | "next" | "failed" | "stopped";

/** One task a fan-out step runs on, with its mark and session. */
export interface FanoutTask {
  addr: Addr;
  mark: Mark;
  session?: Addr;
  error: string;
}

/** One line of the task card's step list. */
export interface StepRow {
  name: string;
  skill: string;
  model?: string;
  mark: Mark;
  session?: Addr;
  fanout?: { done: number; total: number; errors: string[]; tasks: FanoutTask[] };
}

function mark(wf: WorkflowField, i: number, current: number, mine?: Progress): Mark {
  if (i < current || wf.status === "done") return "done";
  if (i === current)
    return wf.status === "waiting" ? "done" : wf.status === "stopped" ? "stopped" : mine?.state === "failed" ? "failed" : "running";
  return i === current + 1 && wf.status === "waiting" ? "waiting" : "next";
}

const stateMarks: Record<string, Mark> = { done: "done", running: "running", failed: "failed" };

/** The steps of a task's run, each with its mark, this task's session and, for fan-out steps, the tasks it runs on. */
export function stepRows(wf: WorkflowField, task: Addr): StepRow[] {
  const current = wf.steps.findIndex((s) => s.name === wf.step);
  return wf.steps.map((s, i) => {
    const mine = s.progress[task];
    const all = Object.entries(s.progress);
    const row: StepRow = { name: s.name, skill: s.skill ?? s.action ?? "", model: s.model, mark: mark(wf, i, current, mine) };
    if (mine?.session) row.session = `session:${mine.session}`;
    if (all.length > 1 || all.some(([t]) => t !== task))
      row.fanout = {
        done: all.filter(([, p]) => p.state === "done").length,
        total: all.length,
        errors: all.flatMap(([, p]) => (p.state === "failed" && p.error ? [p.error] : [])),
        tasks: all.map(([addr, p]) => ({ addr, mark: stateMarks[p.state] ?? "next", session: p.session ? `session:${p.session}` : undefined, error: p.error })),
      };
    return row;
  });
}

/** The steps of a workflow armed on a task, none started yet. */
export function armedRows(steps: Step[]): StepRow[] {
  return steps.map((s) => ({ name: s.name, skill: s.skill ?? s.action ?? "", model: s.model, mark: "next" }));
}

