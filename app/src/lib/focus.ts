import { useSyncExternalStore } from "react";
import type { Addr } from "./types";

let focus: Addr = "app";
let session: Addr | null = null;
const subscribers = new Set<() => void>();
const nodeTasks = new Map<Addr, Addr>();

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** Sets the node the inspector and title bar follow; a session or terminal comes with the task it runs in. */
export function setFocus(addr: Addr, task?: Addr) {
  if (task) nodeTasks.set(addr, task);
  if (addr === focus) return;
  focus = addr;
  session = sessionOf(addr);
  subscribers.forEach((s) => s());
}

/** Returns the focused node address. */
export function getFocus(): Addr {
  return focus;
}

/** Returns the focused node address and re-renders when it changes. */
export function useFocus(): Addr {
  return useSyncExternalStore(subscribe, getFocus);
}

/** Returns the task a node belongs to: the task itself, the root task of an artifact, or a focused session's or terminal's task. */
export function taskOf(addr: Addr): Addr | null {
  if (addr.startsWith("task:")) return addr;
  if (/^(session|terminal):/.test(addr)) return nodeTasks.get(addr) ?? null;
  if (addr.startsWith("artifact:")) return `task:${addr.slice("artifact:".length).split("/")[0]}`;
  return null;
}

/** Returns the session a node is read from: the session itself, or the one focused before an artifact of its task tree was opened. */
export function sessionOf(addr: Addr): Addr | null {
  if (addr.startsWith("session:")) return addr;
  const task = session && taskOf(session);
  return task && addr.startsWith("artifact:") && taskOf(addr) === task.split("/")[0] ? session : null;
}
