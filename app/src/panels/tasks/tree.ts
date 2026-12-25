import { allLevels, type Action, type Addr, type Depth, type Node, type Summary } from "@/lib/types";

/** A project, task or sub-task with its sub-tasks at every depth and its sessions. */
export interface TreeItem {
  addr: Addr;
  kind: string;
  title: string;
  status?: string;
  stage?: string;
  children: TreeItem[];
  sessions: Summary[];
}

type Get = (addr: Addr, depth: Depth) => Promise<Node>;

/** The project of quick tasks: a scratch repository the daemon creates on the first quick-task. */
export const quickProject: Addr = "project:quick";

/** The projects with their tasks, and the archived tasks left without a project when theirs was removed. */
export interface Loaded {
  tree: TreeItem[];
  loose: TreeItem[];
}

/** Reads the app with every level below it, or with two when the daemon is an older one still finishing its sessions. */
async function readApp(get: Get): Promise<{ app: Node; levels: number }> {
  try {
    return { app: await get("app", allLevels), levels: allLevels };
  } catch (e) {
    if (!(e as Error).message.startsWith("depth must be")) throw e;
    return { app: await get("app", 2), levels: 2 };
  }
}

/** Reads every project with its tasks and sub-tasks; quick tasks come first as Quick sessions, once there are some. */
export async function loadTree(get: Get): Promise<Loaded> {
  const { app, levels } = await readApp(get);
  const projects = app.children.filter((c) => c.kind === "project" && (c.addr !== quickProject || c.children?.length));
  const quickFirst = projects.sort((a, b) => Number(b.addr === quickProject) - Number(a.addr === quickProject));
  const [items, loose] = await Promise.all([
    Promise.all(quickFirst.map((p) => expand(p, levels - 1, get))),
    Promise.all(app.children.filter((c) => c.kind === "task").map((t) => expand(t, levels - 2, get))),
  ]);
  return { tree: items.map((i) => (i.addr === quickProject ? { ...i, title: "Quick sessions" } : i)), loose };
}

async function expand(s: Summary, known: number, get: Get): Promise<TreeItem> {
  const children = known > 0 ? (s.children ?? []) : (await get(s.addr, 2)).children;
  const tasks = children.filter((c) => c.kind === "task");
  return {
    addr: s.addr,
    kind: s.kind,
    title: s.title,
    status: s.status,
    stage: s.stage,
    children: await Promise.all(tasks.map((c) => expand(c, known > 0 ? known - 1 : 1, get))),
    sessions: children.filter((c) => c.kind === "session"),
  };
}

/** Every item of the tree, depth first. */
export function walk(items: TreeItem[]): TreeItem[] {
  return items.flatMap((i) => [i, ...walk(i.children)]);
}

/** The status a task row shows: waiting, unread or running when a session of it or its sub-tasks is, its own otherwise. */
export function liveStatus(item: TreeItem, unread: ReadonlySet<Addr> = new Set()): string | undefined {
  const sessions = walk([item]).flatMap((i) => i.sessions);
  const st = new Set(sessions.map((s) => s.status));
  if (st.has("waiting")) return "waiting";
  if (sessions.some((s) => unread.has(s.addr))) return "unread";
  if (st.has("running") || st.has("starting")) return "running";
  return item.status;
}

/** What a collapsed row hides that needs the user: a session waiting for approval, or one with a turn not read yet. */
export function attention(item: TreeItem, unread: ReadonlySet<Addr> = new Set()): "waiting" | "unread" | undefined {
  const status = liveStatus(item, unread);
  return status === "waiting" || status === "unread" ? status : undefined;
}

/** Counts the sessions of the whole tree that are running, waiting for the user, or queued. */
export function sessionCounts(items: TreeItem[]): { running: number; waiting: number; queued: number } {
  const all = walk(items).flatMap((i) => i.sessions.map((s) => s.status));
  const count = (...st: string[]) => all.filter((s) => st.includes(s ?? "")).length;
  return { running: count("running", "starting"), waiting: count("waiting"), queued: count("queued") };
}

/** One visible line of the tree: a project or task with the visible items it can be reordered among, or a session under its task. */
export type Row =
  | { kind: "item"; item: TreeItem; depth: number; siblings: Addr[] }
  | { kind: "session"; session: Summary; task: Addr; depth: number };

/**
 * Flattens the tree into visible rows, each task followed by its sessions then its sub-tasks,
 * skipping collapsed sub-trees, archived tasks and done sessions.
 */
export function rows(items: TreeItem[], collapsed: Set<Addr>, depth = 0): Row[] {
  const visible = items.filter((i) => i.status !== "archived");
  const siblings = visible.map((i) => i.addr).filter((a) => a !== quickProject);
  return visible
    .flatMap((item): Row[] => [
      { kind: "item", item, depth, siblings: item.addr === quickProject ? [] : siblings },
      ...(collapsed.has(item.addr)
        ? []
        : [
            ...item.sessions
              .filter((s) => s.status !== "done")
              .map((session): Row => ({ kind: "session", session, task: item.addr, depth: depth + 1 })),
            ...rows(item.children, collapsed, depth + 1),
          ]),
    ]);
}

/** The archived tasks whose parent is not archived, each with its project, in tree order. */
export function archivedRoots(projects: TreeItem[]): { item: TreeItem; project: TreeItem }[] {
  const roots = (items: TreeItem[]): TreeItem[] => items.flatMap((i) => (i.status === "archived" ? [i] : roots(i.children)));
  return projects.flatMap((project) => roots(project.children).map((item) => ({ item, project })));
}

const live = new Set(["running", "starting", "waiting"]);

/** What a task holds, sub-tasks included: its live and total sessions, and its sub-tasks. */
export function counts(item: TreeItem): { live: number; sessions: number; subtasks: number } {
  const sessions = walk([item]).flatMap((i) => i.sessions);
  return {
    live: sessions.filter((s) => live.has(s.status ?? "")).length,
    sessions: sessions.length,
    subtasks: walk(item.children).length,
  };
}

/** The tasks collapsed by default, done ones, overridden by the user's own toggles. */
export function collapsedSet(items: TreeItem[], toggled: Record<Addr, boolean>): Set<Addr> {
  return new Set(walk(items).filter((i) => toggled[i.addr] ?? i.status === "done").map((i) => i.addr));
}

/** The session a task opens by default: its newest live one, else its newest. */
export function latest(sessions: Summary[]): Summary | undefined {
  return sessions.filter((s) => s.status !== "done").at(-1) ?? sessions.at(-1);
}

const taskActions: (Action & { on: string[] })[] = [
  { name: "done", help: "Mark the task done; its worktree stays", on: ["active"] },
  { name: "reopen", help: "Make the task active again, restoring its worktree", on: ["done", "archived"] },
  { name: "archive", help: "Archive the task and its sub-tasks, removing their worktrees and keeping branches and artifacts", on: ["active", "done"] },
  { name: "rename", help: "Change the task's title; its slug, branch and worktree stay", on: ["active", "done"] },
  { name: "set-stage", help: "Set the task's status from the user's list", on: ["active", "done"] },
  { name: "remove", help: "Delete the task and its sub-tasks from layer8 for good, stopping their sessions and removing their worktrees; branches and artifacts stay", on: ["active", "done"] },
];

/** The actions of a task's right-click menu, known from its status without asking the daemon. */
export function taskMenu(status = "active"): Action[] {
  return taskActions.filter((a) => a.on.includes(status));
}

/** A status a task can be set to; offList marks the task's current one when the user's list no longer holds it. */
export type StageChoice = { value: string; offList?: boolean };

/** The statuses to offer for a task: its current one first when the list lacks it, then the list. */
export function stageChoices(current: string | undefined, list: string[]): StageChoice[] {
  const choices = list.map((value) => ({ value }));
  return current && !list.includes(current) ? [{ value: current, offList: true }, ...choices] : choices;
}

/** The status names a set-stage action accepts, without the empty one that clears it. */
export function stageEnum(action?: { args?: unknown }): string[] {
  const options = (action?.args as { properties?: { stage?: { enum?: string[] } } } | undefined)?.properties?.stage?.enum ?? [];
  return options.filter(Boolean);
}
