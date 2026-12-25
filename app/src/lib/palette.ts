import { areaOf, placeIn } from "@/dock/columns";
import type { PanelDef, Slot } from "@/dock/registry";
import { quickProject } from "@/panels/tasks/tree";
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
  alt?: { label: string; run: () => void };
  run: () => void;
}

const labels: Record<string, string> = {
  open: "Open worktree in…",
  "open-folder": "Open task folder in…",
  reveal: "Reveal in Finder",
  "open-pr": "Open pull request",
  "refresh-pr": "Refresh pull request",
  done: "Mark done",
  set: "Change model, effort or mode",
  "set-link": "Link an issue or URL",
  "set-stage": "Set status",
  say: "Send a message",
  "send-now": "Send queued message now",
  interrupt: "Stop the current turn",
  allow: "Allow tool call",
  deny: "Deny tool call",
  fork: "Fork into a new session",
  "open-terminal": "Open terminal in worktree",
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

const wordStart = (text: string, term: string) => {
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + 1)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return true;
  }
  return false;
};

const initials = (text: string, term: string) => {
  let j = -1;
  for (const ch of term) {
    let k = text.indexOf(ch, j + 1);
    while (k >= 0 && k !== j + 1 && k > 0 && /[\p{L}\p{N}]/u.test(text[k - 1])) k = text.indexOf(ch, k + 1);
    if (k < 0) return false;
    j = k;
  }
  return true;
};

const termScore = (term: string, title: string, extra: string[]): number => {
  if (title === term) return 1;
  if (title.startsWith(term)) return 0.9;
  if (wordStart(title, term)) return 0.8;
  if (title.includes(term)) return 0.6;
  if (extra.some((e) => wordStart(e, term))) return 0.4;
  if (initials(title, term)) return 0.2;
  return 0;
};

/** Scores a row by its title first, then its group and help: exact, prefix, word start, substring, then initials; every word of the search must match. */
export function rank(value: string, search: string, keywords: string[] = []): number {
  const query = search.trim().toLowerCase();
  if (!query) return 1;
  const [title = "", ...rest] = keywords.map((k) => k.toLowerCase());
  const extra = rest.filter(Boolean);
  const whole = termScore(query, title, extra);
  const terms = query.split(/\s+/);
  const parts = terms.map((t) => termScore(t, title, extra));
  const score = parts.includes(0) ? whole : Math.max(whole, (parts.reduce((a, b) => a + b, 0) / parts.length) * 0.95);
  if (!score) return 0;
  return value.startsWith("go:") ? score - 0.01 : score;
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
  newTask: (project: Addr) => void;
}

const navigable = new Set(["project", "task", "session", "artifact"]);

/** Builds the palette rows: actions of the focused node and its parents grouped by node, workflows, commands, a new task in each project, panels, presets and themes, then nodes to focus, archived ones left out. */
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
      // A session's open-terminal continues its conversation; only its … menu offers that.
      if (n.kind === "session" && a.name === "open-terminal") continue;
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

  for (const p of input.app?.children.filter((c) => c.kind === "project" && c.addr !== quickProject) ?? []) {
    add({ id: `new-task:${p.addr}`, group: "New task", title: `New task in ${p.title}`, help: `Start a task in ${p.title}`, run: () => deps.newTask(p.addr) });
  }

  for (const p of input.panels) {
    const other = areaOf(p.defaultPosition) === "right" ? "center" : "right";
    const alt = placeIn(p.areas, other) === other ? { label: other === "right" ? "open on the right" : "open in the center", run: () => deps.openPanel(p.id, other) } : undefined;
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
  for (const [s, parent] of summaries.filter(([s]) => navigable.has(s.kind) && s.status !== "archived")) {
    const task = s.kind === "session" ? parent : undefined;
    add({ id: `go:${s.addr}`, group: "Go to", title: s.title, hint: s.kind, help: s.addr, run: () => deps.focus(s.addr, task) });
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
