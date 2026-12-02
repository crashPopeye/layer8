import type { Addr } from "./types";

const key = (task: Addr) => `layer8:last-session:${task}`;

/** Returns the session last shown for a task, kept across restarts. */
export function lastSession(task: Addr): Addr | undefined {
  return localStorage.getItem(key(task)) ?? undefined;
}

/** Records the session last shown for a task. */
export function rememberSession(task: Addr, session: Addr) {
  localStorage.setItem(key(task), session);
}
