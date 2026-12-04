import type { SerializedDockview } from "dockview-react";
import type { Chrome } from "@/shell/chrome";
import type { Addr } from "@/lib/types";

/** The tool panels of the right column in the Default layout. */
export const inspectorTools = ["artifacts", "changes", "pr", "files"];

/** The kinds of content tab the center workspace opens: one per task, a new task's draft, and a terminal outside any task. */
export type Kind = "task" | "draft" | "terminal";

/** What a task's tab shows: one of its sessions, a new session, an artifact, a terminal, or its changes scrolled to a file. */
export type View =
  | { kind: "session"; addr: Addr }
  | { kind: "new" }
  | { kind: "artifact"; addr: Addr }
  | { kind: "terminal"; addr: Addr }
  | { kind: "diff"; file?: string; at?: number };

/** What a content tab carries: the node it belongs to (a task, or the project of a draft) and, for a task's tab, what it shows. */
export interface Params {
  task: Addr;
  view?: View;
}

/** A content tab: its dockview id, component and params. */
export interface Content {
  id: string;
  kind: Kind;
  params: Params;
}

/** The tab of a task, showing view. */
export const taskTab = (task: Addr, view: View): Content => ({ id: task, kind: "task", params: { task, view } });

/** The draft tab of a new task in a project, created when its first message is sent. */
export const draftTab = (project: Addr): Content => ({ id: `draft:${project}`, kind: "draft", params: { task: project } });

/** The tab of a terminal that belongs to no task. */
export const terminalTab = (terminal: Addr): Content => ({ id: terminal, kind: "terminal", params: { task: "" } });

/** The changes view of a task, scrolled to file when given. */
export const diffView = (file?: string): View => (file ? { kind: "diff", file, at: Date.now() } : { kind: "diff" });

/** Returns the kind of the content tab with this id, or null for a tool panel. */
export function kindOf(id: string): Kind | null {
  const kind = id.includes(":") ? id.slice(0, id.indexOf(":")) : "";
  return ["task", "draft", "terminal"].includes(kind) ? (kind as Kind) : null;
}

/** Returns the node the window focuses while a tab is active: the session, artifact or terminal a task's tab shows, else its task, a draft's project, or the terminal itself. */
export function focusOf(id: string, params: Partial<Params> | undefined): Addr | null {
  const kind = kindOf(id);
  if (kind === "terminal") return id;
  const view = params?.view;
  if (view && "addr" in view) return view.addr;
  return kind ? (params?.task ?? null) : null;
}

interface Preset {
  tab: "chat" | "diff";
  sidebar: boolean;
  inspector: boolean;
}

const builtins: Record<string, Preset> = {
  Default: { tab: "chat", sidebar: true, inspector: true },
  Focus: { tab: "chat", sidebar: true, inspector: false },
  Review: { tab: "diff", sidebar: true, inspector: true },
  "Wide diff": { tab: "diff", sidebar: false, inspector: false },
};

/** Returns what a built-in preset shows for a task: its tab, on its chat or its changes, and whether the sidebar and the right column are open. Default for an unknown name. */
export function arrangement(name: string, task: Addr | null, session: Addr | null) {
  const p = builtins[name] ?? builtins.Default;
  const view: View = p.tab === "diff" ? diffView() : session ? { kind: "session", addr: session } : { kind: "new" };
  const tabs = task ? [taskTab(task, view)] : [];
  return { tabs, sidebar: p.sidebar, inspector: p.inspector };
}

/** The window layout kept in ui:layout: the dock, the side areas, and which dock groups make up the right column. */
export interface Layout {
  version: 4;
  dock: SerializedDockview;
  chrome: Chrome;
  right: string[];
}

/** Says whether a saved layout is of the current shape; older ones fall back to the Default preset. */
export function isCurrent(layout: unknown): layout is Layout {
  return (layout as Layout | null)?.version === 4;
}
