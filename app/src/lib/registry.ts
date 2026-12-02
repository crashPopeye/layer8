import { useSyncExternalStore } from "react";

/** A live set of entries by id that built-ins and plugins add to alike, and React components read. */
export function createRegistry<T extends { id: string }>() {
  let entries = new Map<string, T>();
  const subscribers = new Set<() => void>();
  const changed = (next: Map<string, T>) => {
    entries = next;
    subscribers.forEach((s) => s());
  };
  return {
    /** Adds an entry, replacing any with the same id, and returns the function that removes it. */
    register(e: T): () => void {
      changed(new Map(entries).set(e.id, e));
      return () => {
        if (entries.get(e.id) !== e) return;
        const next = new Map(entries);
        next.delete(e.id);
        changed(next);
      };
    },
    /** Returns every entry by id, in registration order, and re-renders when one is added or removed. */
    use(): Map<string, T> {
      return useSyncExternalStore(
        (s) => {
          subscribers.add(s);
          return () => subscribers.delete(s);
        },
        () => entries,
      );
    },
  };
}
