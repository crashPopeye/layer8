import { useSyncExternalStore } from "react";
import { useClient } from "@/lib/react";
import type { Client } from "@/lib/types";
import { loadTree, type Loaded, type TreeItem } from "./tree";

interface State extends Loaded {
  error: Error | null;
  loaded: boolean;
}

interface Store {
  state: State;
  subscribe: (s: () => void) => () => void;
}

const stores = new WeakMap<Client, Store>();
const reloadDelay = 100;
const retryDelay = 3000;

function storeFor(client: Client): Store {
  let store = stores.get(client);
  if (store) return store;
  const subscribers = new Set<() => void>();
  let loading = false;
  let stale = false;
  let off: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let json = "";
  const set = (state: State) => {
    const next = JSON.stringify([state.tree, state.loose, state.loaded, state.error?.message]);
    if (next === json) return;
    json = next;
    store!.state = state;
    subscribers.forEach((s) => s());
  };
  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(load, delay);
  };
  const load = async () => {
    if (loading) {
      stale = true;
      return;
    }
    loading = true;
    stale = false;
    let failed = false;
    try {
      set({ ...(await loadTree(client.getNode)), error: null, loaded: true });
    } catch (error) {
      failed = true;
      set({ ...store!.state, error: error as Error, loaded: true });
    }
    loading = false;
    if (off && (stale || failed)) schedule(stale ? reloadDelay : retryDelay);
  };
  store = {
    state: { tree: [], loose: [], error: null, loaded: false },
    subscribe(s) {
      subscribers.add(s);
      if (!off) {
        load();
        off = client.subscribe((e) => {
          if (e.type === "resync" || (e.type === "node" && e.data.addrs.some((a) => a === "app" || a.startsWith("project:") || a.startsWith("task:")))) {
            schedule(reloadDelay);
          }
        });
      }
      return () => {
        subscribers.delete(s);
        if (subscribers.size === 0) {
          off?.();
          off = null;
          clearTimeout(timer);
        }
      };
    },
  };
  stores.set(client, store);
  return store;
}

/** The project → task → sub-task tree with sessions, shared by every caller and read again when a project or task changes, the event stream reconnects or a read fails. */
export function useTree(): State {
  const store = storeFor(useClient());
  return useSyncExternalStore(store.subscribe, () => store.state);
}

/** Returns the tree as last read, without subscribing to it. */
export function currentTree(client: Client): TreeItem[] {
  return storeFor(client).state.tree;
}
