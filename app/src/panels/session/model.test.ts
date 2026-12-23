import { describe, expect, it } from "vitest";
import { awaited, bareCommand, editDiff, empty, fold, isQueued, reduce, reduceAll, toolLabel, toolSummary, type SessionEvent } from "./model";

const ev = (type: SessionEvent["type"], data: Record<string, unknown>, id?: number): SessionEvent => ({ id, type, data });
const delta = (type: "text" | "thinking", text: string, parent?: string): SessionEvent => ({
  type,
  partial: true,
  data: { text, ...(parent && { parentToolUseId: parent }) },
});

describe("reduce", () => {
  it("streams deltas into one item and replaces it with the final event, keeping its key", () => {
    const streaming = reduceAll([ev("user", { text: "hi" }, 1), delta("thinking", "hm"), delta("text", "Hel"), delta("text", "lo")]);
    expect(streaming.items.map((i) => [i.kind, "text" in i && i.text, "streaming" in i && i.streaming])).toEqual([
      ["user", "hi", false],
      ["thinking", "hm", true],
      ["text", "Hello", true],
    ]);
    const done = reduceAll([ev("thinking", { text: "hmm." }, 2), ev("text", { text: "Hello!" }, 3)], streaming);
    expect(done.items.slice(1)).toEqual([
      { kind: "thinking", key: "p0", text: "hmm." },
      { kind: "text", key: "p1", text: "Hello!" },
    ]);
  });

  it("skips stored events it has already seen", () => {
    const t = reduceAll([ev("text", { text: "a" }, 5), ev("text", { text: "a" }, 5), ev("text", { text: "old" }, 4)]);
    expect(t.items).toHaveLength(1);
    expect(t.lastId).toBe(5);
  });

  it("pairs tool results with their call and nests subagent work under the tool that started it", () => {
    const t = reduceAll([
      ev("tool_use", { id: "t1", name: "Task", input: { description: "explore" } }, 1),
      ev("tool_use", { id: "t2", name: "Read", input: { file_path: "a.go" }, parentToolUseId: "t1" }, 2),
      delta("text", "found", "t1"),
      ev("tool_result", { toolUseId: "t2", content: [{ type: "text", text: "package a" }] }, 3),
      ev("text", { text: "found it", parentToolUseId: "t1" }, 4),
      ev("tool_result", { toolUseId: "t1", content: "done", isError: false }, 5),
    ]);
    expect(t.items).toEqual([
      {
        kind: "tool",
        key: "t1",
        name: "Task",
        input: { description: "explore" },
        result: { text: "done", isError: false },
        children: [
          { kind: "tool", key: "t2", name: "Read", input: { file_path: "a.go" }, result: { text: "package a", isError: false }, children: [] },
          { kind: "text", key: "p0", text: "found it" },
        ],
      },
    ]);
  });

  it("shows an approval as pending until its decision arrives", () => {
    const pending = reduceAll([ev("approval", { approval: 7, tool: "Bash", input: { command: "go test" }, decision: "pending" }, 1)]);
    expect(pending.items[0]).toMatchObject({ kind: "approval", id: 7, tool: "Bash", decision: "pending" });
    const allowed = reduceAll([ev("approval", { approval: 7, decision: "allow", always: true, by: "user" }, 2)], pending);
    expect(allowed.items).toHaveLength(1);
    expect(allowed.items[0]).toMatchObject({ id: 7, decision: "allow", always: true });
  });

  it("marks a user message queued until the agent takes it in", () => {
    const t = reduceAll([ev("user", { id: "m1", text: "one" }, 1), ev("delivered", { id: "m1" }, 2), ev("user", { id: "m2", text: "two" }, 3)]);
    expect(t.items.map((i) => isQueued(i, "running"))).toEqual([false, true]);
    expect(t.items.map((i) => isQueued(i, "idle"))).toEqual([false, false]);
    const answered = reduceAll([delta("text", "cut"), ev("delivered", { id: "m2" }, 4), ev("result", { costUsd: 0.1 }, 5)], t);
    expect(answered.items.map((i) => isQueued(i, "running"))).toEqual([false, false, false, false]);
    expect(answered.items[2]).toMatchObject({ kind: "text", streaming: false });
  });

  it("keeps where a user message's pastes are", () => {
    const pastes = [{ start: 6, end: 11 }];
    const t = reduceAll([ev("user", { id: "m1", text: "look: PASTE", pastes }, 1)]);
    expect(t.items[0]).toMatchObject({ kind: "user", text: "look: PASTE", pastes });
  });
});

describe("reduceAll", () => {
  const mixed = (n: number): SessionEvent[] =>
    Array.from({ length: n }, (_, i): SessionEvent => {
      const id = i + 1;
      switch (i % 5) {
        case 0:
          return ev("tool_use", { id: `t${id}`, name: "Task", input: {} }, id);
        case 1:
          return delta("text", "x", `t${id - 1}`);
        case 2:
          return ev("text", { text: "sub", parentToolUseId: `t${id - 2}` }, id);
        case 3:
          return ev("tool_result", { toolUseId: `t${id - 3}`, content: "ok" }, id);
        default:
          return delta("text", "y");
      }
    });

  it("folds a batch to the same transcript as folding its events one by one", () => {
    const deltas = Array.from({ length: 5000 }, (_, i) => delta("text", String(i % 10)));
    const one = deltas.reduce(reduce, empty);
    expect(reduceAll(deltas)).toEqual(one);
    expect(reduceAll(mixed(500))).toEqual(mixed(500).reduce(reduce, empty));
  });

  it("never mutates the transcript it folds into, and returns it as is when nothing changes", () => {
    const t = reduceAll(mixed(50));
    const before = structuredClone(t);
    reduceAll([...mixed(60).slice(50).map((e) => ({ ...e, id: e.id && e.id + 50 })), delta("text", "more", "t46")], t);
    expect(t).toEqual(before);
    expect(reduceAll([ev("text", { text: "old" }, 3)], t)).toBe(t);
  });

  it("folds 20 000 mixed events in linear time", () => {
    const events = mixed(20_000);
    const start = performance.now();
    reduceAll(events);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("tool lines", () => {
  it("summarises inputs", () => {
    expect(toolSummary("Bash", { command: "go test ./...\necho" })).toBe("go test ./...");
    expect(toolSummary("Grep", { pattern: "Allow", path: "internal" })).toBe("Allow in internal");
    expect(toolSummary("mcp__layer8__do", { ops: [{ target: "task:a", action: "start-session" }] })).toBe("task:a → start-session");
    expect(toolLabel("mcp__layer8__do")).toBe("layer8 · do");
  });

  it("diffs edits around their common lines", () => {
    const d = editDiff("Edit", { old_string: "a\nb\nc\nd", new_string: "a\nb\nC\nd" })!;
    expect(d).toMatchObject({ added: 1, deleted: 1 });
    expect(d.lines.map((l) => l.kind + l.text)).toEqual(["ctxa", "ctxb", "delc", "addC", "ctxd"]);
    expect(editDiff("Write", { content: "x\ny" })).toMatchObject({ added: 2, deleted: 0 });
    expect(editDiff("Read", {})).toBeNull();
  });
});

describe("commands", () => {
  it("describes a message made of one slash command from the harness's command list", () => {
    const t = reduceAll([
      ev("user", { id: "m1", text: "/layer8:plan", by: "session:8c014bce" }, 1),
      ev("system", { subtype: "commands_changed", commands: [{ name: "layer8:plan", description: "(layer8) Writes NN-plan-&lt;slug&gt;.md." }] }, 2),
    ]);
    expect(t.commands[bareCommand("/layer8:plan")!]).toBe("(layer8) Writes NN-plan-<slug>.md.");
    expect(bareCommand("/layer8:plan fix the dock")).toBeNull();
    expect(bareCommand("hello")).toBeNull();
  });
});

describe("fold", () => {
  const items = reduceAll([
    ev("user", { text: "fix it" }, 1),
    ev("thinking", { text: "look first" }, 2),
    ev("text", { text: "Reading the code." }, 3),
    ev("tool_use", { id: "t1", name: "Read", input: { file_path: "a.go" } }, 4),
    ev("tool_result", { toolUseId: "t1", content: "package a" }, 5),
    ev("text", { text: "Fixed." }, 6),
    ev("result", { durationMs: 34000 }, 7),
    ev("user", { text: "thanks" }, 8),
    ev("tool_use", { id: "t2", name: "Bash", input: { command: "go test" } }, 9),
    ev("approval", { approval: 3, tool: "Bash", input: {}, decision: "pending" }, 10),
  ]).items;

  it("keeps the user's messages and each reply, and folds the work in between", () => {
    const rows = fold(items, new Set([3]));
    expect(rows.map((r) => (r.kind === "work" ? ["work", r.items.length, r.done, r.ms] : [r.kind, "text" in r ? r.text : ""]))).toEqual([
      ["user", "fix it"],
      ["work", 4, true, 34000],
      ["text", "Fixed."],
      ["user", "thanks"],
      ["work", 1, false, undefined],
      ["approval", ""],
    ]);
  });

  const kinds = (events: SessionEvent[]) =>
    fold(reduceAll(events).items, new Set([3])).map((r) => (r.kind === "work" ? `work:${r.done}` : r.kind === "text" ? r.text : r.kind));
  const tool = (id: number, name = "Bash") => ev("tool_use", { id: `t${id}`, name, input: {} }, id);

  it("keeps a finished reply when the agent wakes up again without a user message", () => {
    const events = [ev("user", { text: "go" }, 1), tool(2), ev("text", { text: "Started." }, 3), ev("result", {}, 4), tool(5)];
    expect(kinds(events)).toEqual(["user", "work:true", "Started.", "work:false"]);
    expect(kinds([...events, ev("text", { text: "Merged." }, 6), ev("result", {}, 7)])).toEqual(["user", "work:true", "Started.", "work:true", "Merged."]);
  });

  it("keeps a long answer followed by more work, and folds a short note", () => {
    const answer = "a".repeat(300);
    expect(kinds([ev("text", { text: "Reading." }, 1), tool(2), ev("text", { text: answer }, 3), tool(4)])).toEqual(["work:false", answer]);
  });

  it("keeps the text that introduces a question", () => {
    const approval = ev("approval", { approval: 3, tool: "AskUserQuestion", input: {}, decision: "pending" }, 3);
    expect(kinds([ev("text", { text: "Two options." }, 1), tool(2, "AskUserQuestion"), approval])).toEqual(["Two options.", "work:false", "approval"]);
  });

  it("ends the work of a failed turn", () => {
    expect(kinds([tool(1), ev("result", { isError: true }, 2)])).toEqual(["work:true", "result"]);
  });

  const sent = (id: number) => ev("user", { id: `m${id}`, text: "go" }, id);
  const taken = (id: number, message: number) => ev("delivered", { id: `m${message}` }, id);
  const running = [sent(1), taken(2, 1), tool(3), ev("text", { text: "Reading." }, 4), sent(5), tool(6)];

  it("keeps one work row when a message is queued or sent into a running turn", () => {
    expect(kinds(running)).toEqual(["user", "work:false", "user"]);
    const steered = [...running, taken(7, 5), tool(8)];
    expect(kinds(steered)).toEqual(["user", "work:false", "user"]);
    expect(kinds([...steered, ev("text", { text: "Done." }, 9), ev("result", {}, 10)])).toEqual(["user", "work:true", "user", "Done."]);
    expect(fold(reduceAll(steered).items, new Set(), 3).map((r) => r.kind)).toEqual(["user", "work"]);
  });

  it("starts a new work row for a queued message taken in after the turn ends", () => {
    const events = [...running, ev("text", { text: "Done." }, 7), ev("result", {}, 8), taken(9, 5), tool(10)];
    expect(kinds(events)).toEqual(["user", "work:true", "user", "Done.", "work:false"]);
  });

  it("starts a new turn after an error", () => {
    expect(kinds([sent(1), taken(2, 1), tool(3), ev("error", { message: "exit 1" }, 4), sent(5), taken(6, 5), tool(7)])).toEqual([
      "user",
      "work:true",
      "error",
      "user",
      "work:false",
    ]);
  });

  it("splits an imported session, which has no delivery records, at each user message", () => {
    const events = [sent(1), tool(2), ev("text", { text: "One." }, 3), sent(4), tool(5), ev("text", { text: "Two." }, 6)];
    expect(kinds(events)).toEqual(["user", "work:false", "One.", "user", "work:false", "Two."]);
  });
});

describe("awaited", () => {
  it("names the background tasks a running session waits for between turns", () => {
    const tasks = (id: number, ...descriptions: string[]) =>
      ev("system", { subtype: "background_tasks_changed", tasks: descriptions.map((description) => ({ description })) }, id);
    const working = reduceAll([ev("user", { text: "go" }, 1), tasks(2, "Wait for CI"), ev("text", { text: "Started." }, 3)]);
    expect(awaited(working, "running")).toEqual([]);
    const ended = reduceAll([ev("result", {}, 4)], working);
    expect(awaited(ended, "running")).toEqual(["Wait for CI"]);
    expect(awaited(ended, "idle")).toEqual([]);
    expect(awaited(reduceAll([tasks(5)], ended), "running")).toEqual([]);
  });
});
