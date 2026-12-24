import { useSyncExternalStore } from "react";
import type { Addr, Client, Result } from "./types";

const running = new Map<Addr, string[]>();
const subscribers = new Set<() => void>();

function notify() {
  subscribers.forEach((s) => s());
}

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

function add(addr: Addr, action: string) {
  running.set(addr, [...(running.get(addr) ?? []), action]);
  notify();
}

function remove(addr: Addr, action: string) {
  const left = running.get(addr) ?? [];
  const i = left.indexOf(action);
  const next = left.filter((_, j) => j !== i);
  if (next.length) running.set(addr, next);
  else running.delete(addr);
  notify();
}

/** Reports whether an action takes a task and its sub-tasks out of the tree. */
export const takesAway = (action: string | null) => action === "archive" || action === "remove";

function pendingOn(addr: Addr): string | null {
  const own = running.get(addr);
  if (own) return own[own.length - 1];
  for (const [a, actions] of running) {
    const action = addr.startsWith(`${a}/`) && actions.find(takesAway);
    if (action) return action;
  }
  return null;
}

/** The action running on addr, or "archive" or "remove" when that runs on a task above it; re-renders when that changes. */
export function usePending(addr: Addr): string | null {
  return useSyncExternalStore(subscribe, () => pendingOn(addr));
}

/** Wraps client so every doOps tracks its targets and resolves with ok:false results instead of rejecting. */
export function tracked(client: Client): Client {
  async function doOps(...args: Parameters<Client["doOps"]>): Promise<Result[]> {
    const [ops] = args;
    ops.forEach((op) => add(op.target, op.action));
    try {
      return await client.doOps(...args);
    } catch (e) {
      return ops.map((op) => ({ ok: false, addr: op.target, message: (e as Error).message }));
    } finally {
      ops.forEach((op) => remove(op.target, op.action));
    }
  }
  return { ...client, doOps };
}
