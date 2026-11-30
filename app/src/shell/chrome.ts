import { useSyncExternalStore } from "react";

/** The side areas around the center workspace: whether each is open, its width, and the inspector's tab. */
export interface Chrome {
  sidebar: boolean;
  sidebarWidth: number;
  inspector: boolean;
  inspectorWidth: number;
  inspectorTab: string;
}

let chrome: Chrome = { sidebar: true, sidebarWidth: 260, inspector: true, inspectorWidth: 380, inspectorTab: "artifacts" };
const subscribers = new Set<() => void>();

/** Returns the side areas' state. */
export function getChrome(): Chrome {
  return chrome;
}

/** Changes some of the side areas' state. */
export function setChrome(change: Partial<Chrome>) {
  chrome = { ...chrome, ...change };
  subscribers.forEach((s) => s());
}

/** Calls s whenever the side areas change, until the returned function is called. */
export function onChrome(s: () => void): () => void {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** Returns the side areas' state and re-renders when it changes. */
export function useChrome(): Chrome {
  return useSyncExternalStore(onChrome, getChrome);
}
