import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePending } from "./pending";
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

/** Runs actions on addr, reporting the one running on it and the last result. */
export function useAction(addr: Addr) {
  const client = useClient();
  const busy = usePending(addr);
  const [result, setResult] = useState<Result | null>(null);

  async function run(action: string, args?: unknown): Promise<Result> {
    const [r] = await client.doOps([{ target: addr, action, args }]);
    setResult(r);
    return r;
  }

  return { run, busy, result };
}
