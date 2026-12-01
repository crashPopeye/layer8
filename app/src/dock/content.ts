import type { SerializedDockview } from "dockview-react";
import type { Chrome } from "@/shell/chrome";
import type { Addr } from "@/lib/types";

/** The tool panels of the right column in the Default layout. */
export const inspectorTools = ["artifacts", "changes", "pr", "files"];

/** The kinds of content tab the center workspace opens, each with its own component. */
export type Kind = "session" | "new" | "draft" | "artifact" | "diff" | "terminal";

/** What a content tab carries: the node it belongs to (a task, or the project of a draft) and, for a diff, the file to scroll to. */
export interface Params {
  task: Addr;
  file?: string;
  at?: number;
}

/** A content tab: its dockview id, component and params. */
export interface Content {
  id: string;
  kind: Kind;
  params: Params;
}

/** The tab of a session. */
export const sessionTab = (session: Addr, task: Addr): Content => ({ id: session, kind: "session", params: { task } });

/** The new-session tab of a task. */
export const newTab = (task: Addr): Content => ({ id: `new:${task}`, kind: "new", params: { task } });

/** The draft tab of a new task in a project, created when its first message is sent. */
export const draftTab = (project: Addr): Content => ({ id: `draft:${project}`, kind: "draft", params: { task: project } });

/** The tab of an artifact. */
export const artifactTab = (artifact: Addr, task: Addr): Content => ({ id: artifact, kind: "artifact", params: { task } });

/** The tab of a terminal. */
export const terminalTab = (terminal: Addr, task: Addr): Content => ({ id: terminal, kind: "terminal", params: { task } });

/** The diff tab of a task, scrolled to file when given. */
export const diffTab = (task: Addr, file?: string): Content => ({
  id: `diff:${task}`,
  kind: "diff",
  params: file ? { task, file, at: Date.now() } : { task },
});

/** Returns the kind of the content tab with this id, or null for a tool panel. */
export function kindOf(id: string): Kind | null {
  const kind = id.includes(":") ? id.slice(0, id.indexOf(":")) : "";
  return ["session", "new", "draft", "artifact", "diff", "terminal"].includes(kind) ? (kind as Kind) : null;
}

/** Returns the node the window focuses while a tab is active: the session, artifact or terminal itself, else its task, or a draft's project. */
export function focusOf(id: string, params: Partial<Params> | undefined): Addr | null {
  const kind = kindOf(id);
  if (kind === "session" || kind === "artifact" || kind === "terminal") return id;
  return kind ? (params?.task ?? null) : null;
}

interface Preset {
  tabs: ("chat" | "diff")[];
  sidebar: boolean;
  inspector: boolean;
}

const builtins: Record<string, Preset> = {
  Default: { tabs: ["chat"], sidebar: true, inspector: true },
  Focus: { tabs: ["chat"], sidebar: true, inspector: false },
  Review: { tabs: ["chat", "diff"], sidebar: true, inspector: true },
  "Wide diff": { tabs: ["diff"], sidebar: false, inspector: false },
};

/** Returns what a built-in preset shows for a task: its tabs side by side, and whether the sidebar and the right column are open. Default for an unknown name. */
export function arrangement(name: string, task: Addr | null, session: Addr | null) {
  const p = builtins[name] ?? builtins.Default;
  const chat = task && (session ? sessionTab(session, task) : newTab(task));
  const tabs = !task || !chat ? [] : p.tabs.map((t) => (t === "chat" ? chat : diffTab(task)));
  return { tabs, sidebar: p.sidebar, inspector: p.inspector };
}

/** The window layout kept in ui:layout: the dock, the side areas, and which dock groups make up the right column. */
export interface Layout {
  version: 3;
  dock: SerializedDockview;
  chrome: Chrome;
  right: string[];
}

/** Says whether a saved layout is of the current shape; older ones fall back to the Default preset. */
export function isCurrent(layout: unknown): layout is Layout {
  return (layout as Layout | null)?.version === 3;
}
