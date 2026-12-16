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

function storeFor(client: Client): Store {
  let store = stores.get(client);
  if (store) return store;
  const subscribers = new Set<() => void>();
  let latest = 0;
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
  const load = () => {
    const n = ++latest;
    loadTree(client.getNode).then(
      (loaded) => n === latest && set({ ...loaded, error: null, loaded: true }),
      (error: Error) => n === latest && set({ ...store!.state, error, loaded: true }),
    );
  };
  store = {
    state: { tree: [], loose: [], error: null, loaded: false },
    subscribe(s) {
      subscribers.add(s);
      if (!off) {
        load();
        off = client.subscribe((e) => {
          if (e.type === "resync" || (e.type === "node" && e.data.addrs.some((a) => a === "app" || a.startsWith("project:") || a.startsWith("task:")))) {
            clearTimeout(timer);
            timer = setTimeout(load, reloadDelay);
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

/** The project → task → sub-task tree with sessions, shared by every caller and read again when a project or task changes or the event stream reconnects. */
export function useTree(): State {
  const store = storeFor(useClient());
  return useSyncExternalStore(store.subscribe, () => store.state);
}

/** Returns the tree as last read, without subscribing to it. */
export function currentTree(client: Client): TreeItem[] {
  return storeFor(client).state.tree;
}
