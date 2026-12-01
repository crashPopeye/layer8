import { useCallback, useSyncExternalStore } from "react";
import type { Addr } from "./types";

/** A workflow picked for a task, waiting for the first message to start it. */
export interface Armed {
  workflow: string;
  autopilot: boolean;
}

const armed = new Map<Addr, Armed>();
const subscribers = new Set<() => void>();

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** Arms a workflow on a task, or disarms it with null. Lives in this window only. */
export function arm(task: Addr, a: Armed | null) {
  if (a) armed.set(task, a);
  else armed.delete(task);
  subscribers.forEach((s) => s());
}

/** Returns the workflow armed on a task. */
export function getArmed(task: Addr): Armed | undefined {
  return armed.get(task);
}

/** Returns the workflow armed on a task and re-renders when it changes. */
export function useArmed(task: Addr): Armed | undefined {
  return useSyncExternalStore(subscribe, useCallback(() => armed.get(task), [task]));
}
