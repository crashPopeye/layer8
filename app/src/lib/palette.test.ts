import { FileText } from "lucide-react";
import { expect, it, vi } from "vitest";
import { buildPalette, rank, type PaletteInput } from "./palette";
import type { Node } from "./types";

const node = (n: Partial<Node> & Pick<Node, "addr" | "kind" | "title">): Node => ({ children: [], actions: [], ...n });

const input: PaletteInput = {
  app: node({
    addr: "app",
    kind: "app",
    title: "layer8",
    actions: [{ name: "add-project", help: "Add a project" }],
    children: [
      { addr: "project:api", kind: "project", title: "api", children: [
          { addr: "task:eng-1", kind: "task", title: "Rate limits" },
          { addr: "task:eng-2", kind: "task", title: "Old spike", status: "archived" },
        ],
      },
      { addr: "project:quick", kind: "project", title: "quick" },
      { addr: "workflow:plan", kind: "workflow", title: "plan" },
      { addr: "workflow:broken", kind: "workflow", title: "broken", status: "invalid" },
      { addr: "ui:theme", kind: "ui", title: "theme" },
    ],
  }),
  chain: [
    node({
      addr: "task:eng-1",
      kind: "task",
      title: "Rate limits",
      actions: [
        { name: "start-session", help: "Start an agent session here" },
        { name: "run-workflow", help: "Run a workflow" },
        { name: "open-pr", help: "Open the pull request" },
        { name: "set-link", help: "Link an issue" },
        { name: "advance", help: "Called by workflow skills" },
      ],
      children: [
        { addr: "session:9c41e0aa", kind: "session", title: "Implement" },
        { addr: "artifact:eng-1/plan.md", kind: "artifact", title: "plan.md" },
      ],
    }),
    node({ addr: "project:api", kind: "project", title: "api", actions: [{ name: "create-task", help: "Create a task" }] }),
  ],
  layout: node({ addr: "ui:layout", kind: "ui", title: "layout", fields: { presets: ["Default", "Mine"] } }),
  theme: node({ addr: "ui:theme", kind: "ui", title: "theme", fields: { themes: { layer8: {}, ocean: {} } } }),
  prefersDark: false,
  panels: [{ id: "open-prs", title: "Open PRs", icon: FileText, component: () => null, defaultPosition: "right", plugin: "open-prs" }],
  commands: [{ id: "open-prs.show", title: "Show open PRs", plugin: "open-prs", run: vi.fn() }],
};

function build() {
  const deps = { focus: vi.fn(), act: vi.fn(), run: vi.fn(), openPanel: vi.fn(), savePreset: vi.fn(), deletePreset: vi.fn(), newTask: vi.fn() };
  const items = buildPalette(input, deps);
  const pick = (title: string, group?: string) => {
    const item = items.find((i) => i.title === title && (!group || i.group === group));
    if (!item) throw new Error(`no item ${group ?? ""} ${title}`);
    item.run();
  };
  return { items, deps, pick };
}

it("groups nodes, actions, workflows, layouts, themes, panels and commands", () => {
  const { items } = build();
  const by = (group: string) => items.filter((i) => i.group === group).map((i) => i.title);
  expect(by("Go to")).toEqual(["api", "Rate limits", "quick", "Implement", "plan.md"]);
  expect(by("Task · Rate limits")).toEqual(["Open pull request", "Link an issue or URL"]);
  expect(by("Project · api")).toEqual([]);
  expect(by("layer8")).toEqual(["Add project"]);
  expect(by("Workflows")).toEqual(["Run plan"]);
  expect(by("Layout")).toEqual(["Layout: Default", "Layout: Mine", "Save layout as preset…", "Delete a layout preset…"]);
  expect(by("Theme")).toEqual(["Theme: layer8", "Theme: ocean", "Switch to light mode", "Follow the system's light / dark"]);
  expect(by("Panels")).toEqual(["Open PRs"]);
  expect(by("Commands")).toEqual(["Show open PRs"]);
});

it("names actions for people, keeps their help for the footer, and hides internal and duplicated ones", () => {
  const { items } = build();
  const pr = items.find((i) => i.id === "do:task:eng-1:open-pr")!;
  expect(pr).toMatchObject({ title: "Open pull request", help: "Open the pull request" });
  const ids = items.map((i) => i.id);
  for (const name of ["advance", "run-workflow", "start-session", "create-task"]) expect(ids.some((id) => id.endsWith(`:${name}`))).toBe(false);
});

it("lists every action before the nodes to go to, leaving archived tasks out", () => {
  const { items } = build();
  const groups = [...new Set(items.map((i) => i.group))];
  expect(groups.at(-1)).toBe("Go to");
  expect(items.map((i) => i.title)).not.toContain("Old spike");
});

it("opens a terminal from the task only", () => {
  const openTerminal = { name: "open-terminal", help: "Open a shell" };
  const chain = [
    node({ addr: "session:9c41e0aa", kind: "session", title: "Implement", actions: [openTerminal] }),
    node({ addr: "task:eng-1", kind: "task", title: "Rate limits", actions: [openTerminal] }),
  ];
  const items = buildPalette({ ...input, chain }, build().deps);
  const rows = items.filter((i) => i.id.endsWith(":open-terminal"));
  expect(rows).toMatchObject([{ title: "Open terminal in worktree", group: "Task · Rate limits" }]);
});

it("offers a new task in each project, but not in the scratch one", () => {
  const { items, deps, pick } = build();
  expect(items.filter((i) => i.title.startsWith("New task in")).map((i) => i.title)).toEqual(["New task in api"]);
  pick("New task in api", "New task");
  expect(deps.newTask).toHaveBeenCalledWith("project:api");
});

it("finds a project's new task by a short search", () => {
  const newTask = rank("new-task:project:layer8", "new lay", ["New task in layer8", "New task", ""]);
  expect(newTask).toBeGreaterThan(rank("go:project:layer8", "new lay", ["layer8", "Go to", ""]));
});

it("ranks rows by how closely their title matches the search", () => {
  const rows: [string, string[]][] = [
    ["panel:linear", ["Linear", "Panels", "From the linear plugin"]],
    ["cmd:linear.sync", ["Sync issues", "Commands", "From the linear plugin"]],
    ["go:task:eng-3", ["Linear webhooks", "Go to", "task:eng-3"]],
    ["go:task:eng-4", ["Move to linear", "Go to", "task:eng-4"]],
    ["do:task:eng-1:set-link", ["Link an issue or URL", "Task · Rate limits", "Link an issue"]],
    ["do:task:eng-1:open-pr", ["Open pull request", "Task · Rate limits", "Open the pull request"]],
  ];
  const order = (search: string) =>
    rows
      .map(([value, keywords]) => ({ value, score: rank(value, search, keywords) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.value);
  expect(order("Linear")).toEqual(["panel:linear", "go:task:eng-3", "go:task:eng-4", "cmd:linear.sync"]);
  expect(order("linear sync")).toEqual(["cmd:linear.sync"]);
  expect(order("opr")).toEqual(["do:task:eng-1:open-pr"]);
  expect(order("zzz")).toEqual([]);
});

it("ranks an action above a node to go to when both match as well", () => {
  expect(rank("panel:rates", "rate", ["Rates"])).toBeGreaterThan(rank("go:task:eng-1", "rate", ["Rate limits"]));
  expect(rank("go:task:eng-1", "rate limits", ["Rate limits"])).toBeGreaterThan(rank("panel:rates", "rate limits", ["Rates", "Panels", ""]));
});

it("runs each item through the right dependency", () => {
  const { items, deps, pick } = build();
  pick("Implement");
  expect(deps.focus).toHaveBeenCalledWith("session:9c41e0aa", "task:eng-1");
  pick("api");
  expect(deps.focus).toHaveBeenLastCalledWith("project:api", undefined);
  pick("Open pull request");
  expect(deps.act).toHaveBeenCalledWith("task:eng-1", expect.objectContaining({ name: "open-pr" }));
  pick("Run plan");
  expect(deps.run).toHaveBeenLastCalledWith({ target: "task:eng-1", action: "run-workflow", args: { workflow: "plan" } });
  pick("Layout: Mine");
  expect(deps.run).toHaveBeenLastCalledWith({ target: "ui:layout", action: "preset", args: { name: "Mine" } });
  pick("Follow the system's light / dark");
  expect(deps.run).toHaveBeenLastCalledWith({ target: "ui:theme", action: "set", args: { mode: "system" } });
  pick("Open PRs");
  expect(deps.openPanel).toHaveBeenCalledWith("open-prs");
  items.find((i) => i.id === "panel:open-prs")!.alt!.run();
  expect(deps.openPanel).toHaveBeenLastCalledWith("open-prs", "center");
  pick("Save layout as preset…");
  expect(deps.savePreset).toHaveBeenCalled();
  pick("Show open PRs");
  expect(input.commands[0].run).toHaveBeenCalled();
});

it("offers no workflows, layouts or themes when their nodes are missing", () => {
  const items = buildPalette(
    { app: null, chain: [], layout: null, theme: null, prefersDark: false, panels: [], commands: [] },
    { focus: vi.fn(), act: vi.fn(), run: vi.fn(), openPanel: vi.fn(), savePreset: vi.fn(), deletePreset: vi.fn(), newTask: vi.fn() },
  );
  expect(items).toEqual([]);
});

it("toggles to the scheme opposite the one showing, resolving system mode", () => {
  const toggle = (mode: string, prefersDark: boolean) => {
    const run = vi.fn();
    const theme = { ...input.theme!, fields: { mode } };
    buildPalette({ ...input, theme, prefersDark }, { focus: vi.fn(), act: vi.fn(), run, openPanel: vi.fn(), savePreset: vi.fn(), deletePreset: vi.fn(), newTask: vi.fn() })
      .find((i) => i.id === "mode:toggle")!
      .run();
    return run.mock.calls[0][0].args.mode;
  };
  expect(toggle("dark", false)).toBe("light");
  expect(toggle("light", true)).toBe("dark");
  expect(toggle("system", true)).toBe("light");
  expect(toggle("system", false)).toBe("dark");
});

it("offers no other area for a panel restricted to one", () => {
  const welcome = { id: "welcome", title: "Welcome", icon: FileText, component: () => null, defaultPosition: "center" as const, areas: ["center" as const] };
  const items = buildPalette(
    { app: null, chain: [], layout: null, theme: null, prefersDark: false, panels: [welcome, { ...welcome, id: "artifacts", areas: undefined }], commands: [] },
    { focus: vi.fn(), act: vi.fn(), run: vi.fn(), openPanel: vi.fn(), savePreset: vi.fn(), deletePreset: vi.fn(), newTask: vi.fn() },
  );
  expect(items.find((i) => i.id === "panel:welcome")!.alt).toBeUndefined();
  expect(items.find((i) => i.id === "panel:artifacts")!.alt?.label).toBe("open on the right");
});
