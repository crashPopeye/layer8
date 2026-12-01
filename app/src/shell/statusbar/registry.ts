import { useSyncExternalStore, type FunctionComponent } from "react";

/** A piece of the status bar; its component renders null when it has nothing to show. */
export interface Segment {
  /** Built-in ids like `branch`; plugin segments are `<plugin>:<id>`. */
  id: string;
  title: string;
  component: FunctionComponent;
  /** The plugin that registered the segment; built-in segments have none. */
  plugin?: string;
}

let registry = new Map<string, Segment>();
const subscribers = new Set<() => void>();

function changed(next: Map<string, Segment>) {
  registry = next;
  subscribers.forEach((s) => s());
}

/** Adds a segment, replacing any segment with the same id, and returns the function that removes it. */
export function registerSegment(s: Segment): () => void {
  changed(new Map(registry).set(s.id, s));
  return () => {
    if (registry.get(s.id) !== s) return;
    const next = new Map(registry);
    next.delete(s.id);
    changed(next);
  };
}

/** Returns every registered segment by id and re-renders when one is added or removed. */
export function useSegments(): Map<string, Segment> {
  return useSyncExternalStore(
    (s) => {
      subscribers.add(s);
      return () => subscribers.delete(s);
    },
    () => registry,
  );
}
