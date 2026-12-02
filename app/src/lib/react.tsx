import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { nodeStore, type NodeState } from "./node-store";
import type { Addr, Client, Depth, Result } from "./types";

const ClientContext = createContext<Client | null>(null);

/** Makes a Client available to useClient and useNode. */
export function ClientProvider({ client, children }: { client: Client; children: ReactNode }) {
  return <ClientContext.Provider value={client}>{children}</ClientContext.Provider>;
}

/** Returns the Client from the nearest ClientProvider. */
export function useClient(): Client {
  const client = useContext(ClientContext);
  if (!client) throw new Error("useClient outside ClientProvider");
  return client;
}

/** Reads the node at addr and reads it again whenever a `node` event names it; callers of the same addr and depth share one read. */
export function useNode(addr: Addr, depth: Depth = 1): NodeState {
  const store = nodeStore(useClient());
  const subscribe = useCallback((notify: () => void) => store.subscribe(addr, depth, notify), [store, addr, depth]);
  return useSyncExternalStore(subscribe, () => store.get(addr, depth));
}

/** Runs actions on addr one at a time, tracking which one is running and the last result. */
export function useAction(addr: Addr) {
  const client = useClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function run(action: string, args?: unknown): Promise<Result> {
    setBusy(action);
    const r = await client
      .doOps([{ target: addr, action, args }])
      .then(([r]) => r, (e: Error) => ({ ok: false, addr, message: e.message }));
    setResult(r);
    setBusy(null);
    return r;
  }

  return { run, busy, result };
}
