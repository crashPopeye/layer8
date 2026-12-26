import type { Sound } from "@/lib/sound";
import type { StatusBarLayout } from "@/shell/statusbar/layout";
import { useNode } from "./react";
import type { Rule } from "./shortcuts";

/** A window command reachable by a key; key is its built-in binding, written like `⌘⇧N`. */
export interface Shortcut {
  id: string;
  title: string;
  key: string;
}

/** Every window shortcut, in the order the settings list them. */
export const shortcuts: Shortcut[] = [
  { id: "palette", title: "Command palette", key: "⌘K" },
  { id: "new-task", title: "New task", key: "⌘N" },
  { id: "new-subtask", title: "New sub-task", key: "⌘⇧N" },
  { id: "quick-session", title: "Quick task", key: "⌘⌥N" },
  { id: "new-session", title: "New session", key: "⌘T" },
  { id: "settings", title: "Settings", key: "⌘," },
  { id: "new-terminal", title: "New terminal", key: "⌃`" },
  { id: "toggle-terminal", title: "Toggle terminal", key: "⌘J" },
  { id: "open-task-folder", title: "Open task folder in terminal app", key: "⌘⇧J" },
  { id: "close-tab", title: "Close tab", key: "⌘W" },
  { id: "reopen-tab", title: "Reopen closed tab", key: "⌘⇧T" },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: `tab-${n}`, title: `Go to tab ${n}`, key: `⌘${n}` })),
  // Last, so an older command the user bound to ⌘; keeps it: match takes the first.
  { id: "labels", title: "Show labels", key: "⌘;" },
];

const modifiers = new Set(["Meta", "Control", "Alt", "Shift"]);

/** The key a keyboard event presses, like `⌘⇧N`, or null for a lone modifier. */
export function combo(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): string | null {
  if (modifiers.has(e.key)) return null;
  const key = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return `${e.metaKey ? "⌘" : ""}${e.ctrlKey ? "⌃" : ""}${e.altKey ? "⌥" : ""}${e.shiftKey ? "⇧" : ""}${key}`;
}

/** Whether a key holds ⌘, ⌃ or ⌥, so it cannot clash with typing. */
export const hasModifier = (key: string) => /[⌘⌃⌥]/.test(key);

/** The key of every shortcut: its override when there is one, its built-in key otherwise. */
export function resolve(overrides?: Record<string, string> | null): Record<string, string> {
  return Object.fromEntries(shortcuts.map((s) => [s.id, overrides?.[s.id] || s.key]));
}

/** The id of the shortcut the event presses, if any. */
export function match(keys: Record<string, string>, e: KeyboardEvent): string | undefined {
  const pressed = combo(e);
  return pressed ? Object.keys(keys).find((id) => keys[id] === pressed) : undefined;
}

/** The fields of the ui:settings node. */
export interface UiSettings {
  defaults?: Record<string, string> | null;
  keys?: Record<string, string> | null;
  statusBar?: StatusBarLayout | null;
  shortcuts?: Rule[];
  stages?: string[];
  sound?: Sound;
  vimKeys?: boolean;
  vimEditor?: boolean;
  labelMode?: boolean;
  pinnedPanels?: string[] | null;
}

/** The key of every shortcut, following the bindings saved in ui:settings. */
export function useKeys(): Record<string, string> {
  return resolve((useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.keys);
}
