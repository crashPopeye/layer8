import { expect, it, vi } from "vitest";
import { demoSeed, mockClient } from "@/lib/mock";
import type { Node, Summary } from "@/lib/types";
import { archivedRoots, collapsedSet, counts, liveStatus, loadTree, menuActions, rows, stageChoices, type Row, type TreeItem } from "./tree";

it("reads projects, tasks and sub-tasks at every depth, leaving artifacts out", async () => {
  const client = mockClient([
    ...demoSeed,
    { target: "task:eng-482/pr2-middleware", action: "create-subtask", args: { name: "fixups" } },
    { target: "task:eng-482/pr2-middleware/fixups", action: "create-subtask", args: { name: "deeper" } },
  ]);
  const get = vi.fn(client.getNode);
  const { tree } = await loadTree(get);

  const titles = (items: typeof tree): unknown[] =>
    items.map((i) => (i.children.length ? [i.title, titles(i.children)] : i.title));
  expect(titles(tree)).toEqual([
    [
      "api-gateway",
      [
        "ENG-470 Retry webhooks",
        ["ENG-482 Rate-limit uploads", ["pr1-store", ["pr2-middleware", [["fixups", ["deeper"]]]], "pr3-docs"]],
      ],
    ],
    ["web-app", ["ENG-501 Upload progress UI"]],
  ]);
  expect(tree[0].children[1].children[0]).toMatchObject({ addr: "task:eng-482/pr1-store", kind: "task", status: "done", stage: "Todo" });
  expect(get.mock.calls.map(([addr]) => addr).sort()).toEqual([
    "app",
    "task:eng-470",
    "task:eng-482",
    "task:eng-482/pr2-middleware/fixups",
    "task:eng-501",
  ]);
});

it("flattens to rows, honouring collapsed nodes and hiding archived tasks", async () => {
  const client = mockClient([...demoSeed, { target: "task:eng-470", action: "archive" }]);
  const { tree } = await loadTree(client.getNode);
  const show = (r: Row[]) => r.filter((x) => x.kind === "item").map(({ item, depth }) => `${"  ".repeat(depth)}${item.title}`);

  expect(show(rows(tree, new Set(["task:eng-482"])))).toEqual([
    "api-gateway",
    "  ENG-482 Rate-limit uploads",
    "web-app",
    "  ENG-501 Upload progress UI",
  ]);
  expect(show(rows(tree, new Set(["project:web-app"])))).toEqual([
    "api-gateway",
    "  ENG-482 Rate-limit uploads",
    "    pr1-store",
    "    pr2-middleware",
    "    pr3-docs",
    "web-app",
  ]);
});

const task = (addr: string, children: TreeItem[], sessions: [string, string][], status = "active"): TreeItem => ({
  addr,
  kind: "task",
  title: addr,
  status,
  children,
  sessions: sessions.map(([id, st]) => ({ addr: `session:${id}`, kind: "session", title: id, status: st })),
});

const sample = () => [
  task("task:a", [task("task:a/pr1", [], [["s2", "waiting"]]), task("task:a/pr2", [], [["s3", "done"]], "done")], [["s1", "running"], ["s0", "done"]]),
];

it("places a task's sessions before its sub-tasks, hiding done sessions", () => {
  const show = (r: Row[]) =>
    r.map((x) => `${"  ".repeat(x.depth)}${x.kind === "item" ? x.item.addr : `${x.session.addr} of ${x.task}`}`);

  expect(show(rows(sample(), new Set()))).toEqual([
    "task:a",
    "  session:s1 of task:a",
    "  task:a/pr1",
    "    session:s2 of task:a/pr1",
    "  task:a/pr2",
  ]);
  expect(show(rows(sample(), new Set(["task:a/pr1"])))).toEqual(["task:a", "  session:s1 of task:a", "  task:a/pr1", "  task:a/pr2"]);
  expect(show(rows(sample(), new Set(["task:a"])))).toEqual(["task:a"]);
});

it("lists the archived tasks whose parent is not archived, with their project", () => {
  const a = task("task:a", [task("task:a/pr1", [], [], "archived")], [], "archived");
  const b = task("task:b", [task("task:b/pr1", [], [], "archived")], []);
  const project: TreeItem = { addr: "project:p", kind: "project", title: "p", children: [a, b], sessions: [] };
  expect(archivedRoots([project]).map(({ item, project }) => [item.addr, project.addr])).toEqual([
    ["task:a", "project:p"],
    ["task:b/pr1", "project:p"],
  ]);
});

it("counts live and total sessions across sub-tasks, and the sub-tasks", () => {
  const [a] = sample();
  expect(counts(a)).toEqual({ live: 2, sessions: 4, subtasks: 2 });
  expect(counts(a.children[1])).toEqual({ live: 0, sessions: 1, subtasks: 0 });
});

it("collapses done tasks by default, unless the user toggled them", () => {
  expect(collapsedSet(sample(), {})).toEqual(new Set(["task:a/pr2"]));
  expect(collapsedSet(sample(), { "task:a/pr2": false, "task:a": true })).toEqual(new Set(["task:a"]));
});

it("lists only projects among the app's children", async () => {
  const app = {
    addr: "app",
    kind: "app",
    title: "layer8",
    actions: [],
    children: [
      { addr: "project:api", kind: "project", title: "api", children: [] },
      { addr: "ui", kind: "ui", title: "UI" },
      { addr: "workflow:feature", kind: "workflow", title: "feature" },
    ],
  };
  const { tree } = await loadTree(async () => app);
  expect(tree.map((i) => i.addr)).toEqual(["project:api"]);
});

it("keeps only the allow-listed actions in a task's menu, in their order", () => {
  const actions = ["create-subtask", "rename", "set-stage", "done", "set-link", "add-comment", "advance", "commit", "archive", "stop-workflow"].map(
    (name) => ({ name, help: "" }),
  );
  expect(menuActions("task:eng-482", actions).map((a) => a.name)).toEqual(["rename", "set-stage", "done", "archive"]);
  expect(menuActions("project:web-app", actions)).toEqual(actions);
});

it("lists quick tasks first as Quick sessions, and hides the scratch project while it has none", async () => {
  const project = (name: string, tasks: string[]): Summary => ({
    addr: `project:${name}`,
    kind: "project",
    title: name,
    children: tasks.map((t) => ({ addr: `task:${t}`, kind: "task", title: t, children: [] })),
  });
  const app = (...children: Summary[]) => async (): Promise<Node> => ({ addr: "app", kind: "app", title: "layer8", children, actions: [] });

  const titles = (tree: TreeItem[]) => tree.map((i) => i.title);
  expect(titles((await loadTree(app(project("api", ["a"]), project("quick", ["q"])))).tree)).toEqual(["Quick sessions", "api"]);
  expect(titles((await loadTree(app(project("api", ["a"]), project("quick", [])))).tree)).toEqual(["api"]);
});

it("offers a task's off-list status first, marked, then the user's list", () => {
  const list = ["Spec", "Build"];
  expect(stageChoices("Review", list)).toEqual([{ value: "Review", offList: true }, { value: "Spec" }, { value: "Build" }]);
  expect(stageChoices("Build", list)).toEqual([{ value: "Spec" }, { value: "Build" }]);
  expect(stageChoices("", list)).toEqual([{ value: "Spec" }, { value: "Build" }]);
});

it("shows a task unread when a session of it or its sub-tasks finished a turn out of sight, below waiting", () => {
  const session = (addr: string, status: string) => ({ addr, kind: "session", title: addr, status }) as Summary;
  const task = (sessions: Summary[], children: TreeItem[] = []): TreeItem => ({ addr: "task:t", kind: "task", title: "t", status: "active", children, sessions });
  const sub = task([session("session:b", "idle")]);
  const unread = new Set(["session:b"]);
  expect(liveStatus(task([session("session:a", "running")], [sub]), unread)).toBe("unread");
  expect(liveStatus(task([session("session:a", "waiting")], [sub]), unread)).toBe("waiting");
  expect(liveStatus(task([session("session:a", "running")], [sub]))).toBe("running");
});
