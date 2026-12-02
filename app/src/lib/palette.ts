import { defaultFilter } from "cmdk";
import { areaOf } from "@/dock/columns";
import type { PanelDef, Slot } from "@/dock/registry";
import { resolveMode, type Mode } from "./theme";
import type { Action, Addr, Client, Node, Op, Summary } from "./types";

/** A ⌘K command: built in, or registered by a plugin. */
export interface Command {
  id: string;
  title: string;
  group?: string;
  plugin?: string;
  key?: string;
  run: () => void;
}

const registry = new Map<string, Command>();

/** Adds a ⌘K command, replacing any with the same id, and returns the function that removes it. */
export function registerCommand(cmd: Command): () => void {
  registry.set(cmd.id, cmd);
  return () => {
    if (registry.get(cmd.id) === cmd) registry.delete(cmd.id);
  };
}

/** Returns every registered command. */
export function commands(): Command[] {
  return [...registry.values()];
}

/** One row of the palette: a title always shown, the help shown in the footer while selected, and an optional ⌘↵ alternative. */
export interface Item {
  id: string;
  group: string;
  title: string;
  hint?: string;
  help?: string;
  page?: "archived";
  alt?: { label: string; run: () => void };
  run: () => void;
}

const labels: Record<string, string> = {
  open: "Open worktree in…",
  "open-pr": "Open pull request",
  "refresh-pr": "Refresh pull request",
  done: "Mark done",
  set: "Change model, effort or mode",
  "set-link": "Link an issue or URL",
  say: "Send a message",
  "send-now": "Send queued message now",
  interrupt: "Stop the current turn",
  allow: "Allow tool call",
  deny: "Deny tool call",
  fork: "Fork into a new session",
  "open-terminal": "Open in terminal",
  commit: "Commit changes",
  push: "Push branch",
  "send-comments": "Send comments to agent",
  "next-step": "Start next workflow step",
  "stop-workflow": "Stop workflow",
  "set-autopilot": "Autopilot",
  "reload-workflows": "Reload workflows",
  "add-shortcut": "Pin a shortcut",
  "remove-shortcut": "Unpin a shortcut",
};

/** The human name of an action: a curated label, else its name in sentence case. */
export function actionTitle(name: string): string {
  return labels[name] ?? name[0].toUpperCase() + name.slice(1).replaceAll("-", " ");
}

const hidden = new Set([
  "advance",
  "report",
  "save-layout",
  "notify",
  "write",
  "focus",
  "open-panel",
  "save-workflow",
  "run-workflow",
  "create-task",
  "create-subtask",
  "start-session",
  "quick-task",
]);

/** The palette group of a node's actions: the node's kind and title, or layer8 for the app. */
export function scopeOf(n: Pick<Node, "kind" | "title">): string {
  return n.kind === "app" ? "layer8" : `${n.kind[0].toUpperCase()}${n.kind.slice(1)} · ${n.title}`;
}

/** Scores a row against the search so every matching action outranks every matching node to go to. */
export function rank(value: string, search: string, keywords?: string[]): number {
  const score = defaultFilter(value, search, keywords);
  if (!score) return 0;
  return value.startsWith("go:") ? score / 2 : 0.5 + score / 2;
}

/** What the palette is built from: the app, the focused node then its parents, the ui nodes, panels and commands. */
export interface PaletteInput {
  app: Node | null;
  chain: Node[];
  layout: Node | null;
  theme: Node | null;
  prefersDark: boolean;
  panels: PanelDef[];
  commands: Command[];
}

/** What palette items do when picked. */
export interface PaletteDeps {
  focus: (addr: Addr, task?: Addr) => void;
  act: (addr: Addr, action: Action) => void;
  run: (op: Op) => void;
  openPanel: (id: string, slot?: Slot) => void;
  savePreset: () => void;
  deletePreset: () => void;
}

const navigable = new Set(["project", "task", "session", "artifact"]);

/** Builds the palette rows: actions of the focused node and its parents grouped by node, workflows, commands, panels, presets and themes, then nodes to focus, archived tasks on their own page. */
export function buildPalette(input: PaletteInput, deps: PaletteDeps): Item[] {
  const items: Item[] = [];
  const seen = new Set<string>();
  const add = (item: Item) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  for (const n of [...input.chain, ...(input.app ? [input.app] : [])]) {
    for (const a of n.actions.filter((a) => !hidden.has(a.name))) {
      add({ id: `do:${n.addr}:${a.name}`, group: scopeOf(n), title: actionTitle(a.name), help: a.help, run: () => deps.act(n.addr, a) });
    }
  }

  const task = input.chain.find((n) => n.actions.some((a) => a.name === "run-workflow"));
  if (task) {
    for (const w of input.app?.children.filter((c) => c.kind === "workflow" && c.status !== "invalid") ?? []) {
      const op = { target: task.addr, action: "run-workflow", args: { workflow: w.title } };
      add({ id: `workflow:${w.title}`, group: "Workflows", title: `Run ${w.title}`, help: `Run the ${w.title} workflow on ${task.title}`, run: () => deps.run(op) });
    }
  }

  for (const c of input.commands) {
    add({ id: `cmd:${c.id}`, group: c.group ?? "Commands", title: c.title, hint: c.key, help: c.plugin && `From the ${c.plugin} plugin`, run: c.run });
  }

  for (const p of input.panels) {
    const other = areaOf(p.defaultPosition) === "right" ? "center" : "right";
    const alt = { label: other === "right" ? "open on the right" : "open in the center", run: () => deps.openPanel(p.id, other) };
    add({ id: `panel:${p.id}`, group: "Panels", title: p.title, help: p.plugin && `From the ${p.plugin} plugin`, alt, run: () => deps.openPanel(p.id) });
  }

  for (const name of (input.layout?.fields?.presets as string[] | undefined) ?? []) {
    const op = { target: "ui:layout", action: "preset", args: { name } };
    add({ id: `preset:${name}`, group: "Layout", title: `Layout: ${name}`, run: () => deps.run(op) });
  }
  if (input.layout) {
    add({ id: "preset:save", group: "Layout", title: "Save layout as preset…", run: deps.savePreset });
    add({ id: "preset:delete", group: "Layout", title: "Delete a layout preset…", run: deps.deletePreset });
  }

  for (const theme of Object.keys((input.theme?.fields?.themes as object | undefined) ?? {})) {
    const op = { target: "ui:theme", action: "set", args: { theme } };
    add({ id: `theme:${theme}`, group: "Theme", title: `Theme: ${theme}`, run: () => deps.run(op) });
  }
  if (input.theme) {
    const dark = resolveMode((input.theme.fields?.mode as Mode | undefined) ?? "dark", input.prefersDark) === "dark";
    const op = { target: "ui:theme", action: "set", args: { mode: dark ? "light" : "dark" } };
    add({ id: "mode:toggle", group: "Theme", title: `Switch to ${dark ? "light" : "dark"} mode`, run: () => deps.run(op) });
    const system = { target: "ui:theme", action: "set", args: { mode: "system" } };
    add({ id: "mode:system", group: "Theme", title: "Follow the system's light / dark", run: () => deps.run(system) });
  }

  const summaries: [Summary, Addr][] = [
    ...(input.app?.children ?? []).flatMap((p): [Summary, Addr][] => [[p, "app"], ...(p.children ?? []).map((t): [Summary, Addr] => [t, p.addr])]),
    ...input.chain.flatMap((n) => n.children.map((c): [Summary, Addr] => [c, n.addr])),
  ];
  for (const [s, parent] of summaries.filter(([s]) => navigable.has(s.kind))) {
    const task = s.kind === "session" ? parent : undefined;
    const run = () => deps.focus(s.addr, task);
    if (s.status === "archived") add({ id: `go:${s.addr}`, group: "Archived tasks", title: s.title, hint: s.kind, help: s.addr, page: "archived", run });
    else add({ id: `go:${s.addr}`, group: "Go to", title: s.title, hint: s.kind, help: s.addr, run });
  }
  return items;
}

/** Reads the nodes the palette is built from: the focused node and its parents with their actions, the app with projects and tasks, and the ui nodes. */
export async function paletteNodes(client: Client, focus: Addr): Promise<Pick<PaletteInput, "app" | "chain" | "layout" | "theme">> {
  const get = (addr: Addr, depth: 0 | 1 | 2) => client.getNode(addr, depth).catch(() => null);
  const chain: Node[] = [];
  for (let a: Addr | undefined = focus; a && a !== "app"; ) {
    const n = await get(a, 1);
    if (!n) break;
    chain.push(n);
    a = (n.fields?.parent ?? n.fields?.task) as Addr | undefined;
  }
  const [app, layout, theme] = await Promise.all([get("app", 2), get("ui:layout", 0), get("ui:theme", 0)]);
  return { app, chain, layout, theme };
}
