import { useEffect, useRef, useSyncExternalStore } from "react";
import { useFocus } from "@/lib/focus";
import { endedTurns, sessionStatuses } from "@/lib/sound";
import type { Addr } from "@/lib/types";
import { useTree } from "@/panels/tasks/use-tree";

let unread: ReadonlySet<Addr> = new Set();
const subscribers = new Set<() => void>();

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

function update(next: ReadonlySet<Addr>) {
  if (next.size === unread.size && [...next].every((a) => unread.has(a))) return;
  unread = next;
  subscribers.forEach((s) => s());
}

/**
 * The unread sessions after a status change: a session that finished its turn idle out of focus becomes unread,
 * and stays so until it is focused or leaves idle.
 */
export function nextUnread(unread: ReadonlySet<Addr>, before: Map<Addr, string>, after: Map<Addr, string>, focus: Addr): Set<Addr> {
  const ended = endedTurns(before, after).filter((a) => after.get(a) === "idle");
  return new Set([...unread, ...ended].filter((a) => a !== focus && after.get(a) === "idle"));
}

/** The sessions that finished a turn the user has not looked at yet. */
export function useUnread(): ReadonlySet<Addr> {
  return useSyncExternalStore(subscribe, () => unread);
}

/** Keeps the unread sessions in step with the tree and the focus. */
export function useUnreadTracker() {
  const { tree } = useTree();
  const focus = useFocus();
  const last = useRef(new Map<Addr, string>());
  useEffect(() => {
    const now = sessionStatuses(tree);
    update(nextUnread(unread, last.current, now, focus));
    last.current = now;
  }, [tree, focus]);
}
