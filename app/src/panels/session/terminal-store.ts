import { useSyncExternalStore } from "react";
import type { Addr } from "@/lib/types";

const heightKey = "layer8:terminal-height";
const panes = new Map<Addr, Addr>();
const subscribers = new Set<() => void>();
let height = Number(localStorage.getItem(heightKey)) || 280;

function changed() {
  subscribers.forEach((s) => s());
}

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** Returns the terminal the task's pane shows, or null when the pane is hidden. */
export function paneOf(task: Addr): Addr | null {
  return panes.get(task) ?? null;
}

/** Shows terminal in the task's pane. */
export function showTerminal(task: Addr, terminal: Addr) {
  panes.set(task, terminal);
  changed();
}

/** Hides the task's pane; its terminals keep running. */
export function hideTerminal(task: Addr) {
  panes.delete(task);
  changed();
}

/** Returns the task's shown terminal and re-renders when it changes. */
export function usePane(task: Addr): Addr | null {
  return useSyncExternalStore(subscribe, () => paneOf(task));
}

/** Returns the pane height in pixels. */
export function paneHeight(): number {
  return height;
}

/** Returns the pane height in pixels and re-renders when it changes. */
export function usePaneHeight(): number {
  return useSyncExternalStore(subscribe, paneHeight);
}

/** Sets the pane height, clamped to [120, 0.8 × innerHeight], and remembers it in localStorage. */
export function setPaneHeight(px: number) {
  height = Math.round(Math.max(120, Math.min(px, 0.8 * innerHeight)));
  localStorage.setItem(heightKey, String(height));
  changed();
}
