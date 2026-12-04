import { useMemo, useSyncExternalStore, type FunctionComponent } from "react";
import type { LucideIcon } from "lucide-react";
import type { Area } from "./columns";

/** Where a panel opens by default: right and right-bottom open in the right column, left and center in the center. */
export type Slot = "left" | "center" | "right" | "right-bottom";

export interface PanelDef {
  id: string;
  title: string;
  icon: LucideIcon;
  component: FunctionComponent;
  defaultPosition: Slot;
  /** The areas the panel may sit in; any when absent. */
  areas?: Area[];
  /** The plugin that registered the panel; built-in panels have none. */
  plugin?: string;
}

let registry = new Map<string, PanelDef>();
const subscribers = new Set<() => void>();

function changed(next: Map<string, PanelDef>) {
  registry = next;
  subscribers.forEach((s) => s());
}

/** Adds a panel to the dock, replacing any panel with the same id, and returns the function that removes it. */
export function registerPanel(def: PanelDef): () => void {
  changed(new Map(registry).set(def.id, def));
  return () => {
    if (registry.get(def.id) !== def) return;
    const next = new Map(registry);
    next.delete(def.id);
    changed(next);
  };
}

/** Returns the registered panel with this id. */
export function panel(id: string): PanelDef | undefined {
  return registry.get(id);
}

/** Returns every registered panel, in registration order. */
export function panels(): PanelDef[] {
  return [...registry.values()];
}

/** Returns every registered panel and re-renders when one is added or removed. */
export function usePanels(): PanelDef[] {
  const map = useSyncExternalStore(
    (s) => {
      subscribers.add(s);
      return () => subscribers.delete(s);
    },
    () => registry,
  );
  return useMemo(() => [...map.values()], [map]);
}
