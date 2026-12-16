import { Unreachable } from "./client";
import type { Addr, Client, Depth, Node } from "./types";

export interface NodeState {
  node: Node | null;
  error: Error | null;
}

export interface NodeStore {
  get(addr: Addr, depth: Depth): NodeState;
  subscribe(addr: Addr, depth: Depth, notify: () => void): () => void;
}

interface Entry {
  state: NodeState;
  json: string;
  notify: Set<() => void>;
  latest: number;
  off: (() => void) | null;
  retry?: ReturnType<typeof setTimeout>;
}

const empty: NodeState = { node: null, error: null };
const retryDelay = 3000;
const stores = new WeakMap<Client, NodeStore>();

/** One read per (addr, depth) shared by every subscriber of client, read again when a `node` event names addr or the daemon could not be reached. */
export function nodeStore(client: Client): NodeStore {
  let store = stores.get(client);
  if (store) return store;
  const entries = new Map<string, Entry>();
  const entry = (addr: Addr, depth: Depth) => {
    const key = `${addr}@${depth}`;
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { state: empty, json: "", notify: new Set(), latest: 0, off: null }));
    return e;
  };
  const set = (e: Entry, state: NodeState, json: string) => {
    if (json === e.json && state.error === null && e.state.error === null) return;
    e.state = state;
    e.json = json;
    e.notify.forEach((n) => n());
  };
  const load = (addr: Addr, depth: Depth, e: Entry) => {
    const n = ++e.latest;
    clearTimeout(e.retry);
    client.getNode(addr, depth).then(
      (node) => n === e.latest && set(e, { node, error: null }, JSON.stringify(node)),
      (error: Error) => {
        if (n !== e.latest) return;
        if (e.off && error instanceof Unreachable) e.retry = setTimeout(() => load(addr, depth, e), retryDelay);
        set(e, { node: null, error }, "");
      },
    );
  };
  store = {
    get: (addr, depth) => entry(addr, depth).state,
    subscribe(addr, depth, notify) {
      const e = entry(addr, depth);
      e.notify.add(notify);
      if (!e.off) {
        load(addr, depth, e);
        e.off = client.subscribe((ev) => {
          if (ev.type === "resync" || (ev.type === "node" && ev.data.addrs.includes(addr))) load(addr, depth, e);
        });
      }
      return () => {
        e.notify.delete(notify);
        if (e.notify.size === 0) {
          e.off?.();
          e.off = null;
          clearTimeout(e.retry);
        }
      };
    },
  };
  stores.set(client, store);
  return store;
}
