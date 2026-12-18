import { eventTypes, type Client, type L8Event, type Op, type Result } from "./types";

export interface DaemonInfo {
  url: string;
  token: string;
}

/** A request the daemon did not answer, or whose answer was cut off. */
export class Unreachable extends Error {
  constructor() {
    super("Can't reach the layer8 daemon");
  }
}

/** A request the daemon answered with 404: the node or path does not exist. */
export class NotFound extends Error {}

const unreachable = () => {
  throw new Unreachable();
};

/** Returns a Client that talks to a running layer8d over HTTP and SSE. */
export function httpClient({ url, token }: DaemonInfo): Client {
  const base = url.replace(/\/$/, "");
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const listeners = new Set<(e: L8Event) => void>();
  let source: EventSource | null = null;

  async function call<T>(path: string, init?: RequestInit, actor = "user"): Promise<T> {
    const res = await fetch(base + path, { ...init, headers: { ...headers, "X-Layer8-Actor": actor } }).catch(unreachable);
    const body = await res.json().catch(res.ok ? unreachable : () => ({}));
    if (res.status === 404) throw new NotFound(body.error ?? "404 Not Found");
    if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
    return body as T;
  }

  function open() {
    source = new EventSource(`${base}/api/events?token=${encodeURIComponent(token)}`);
    let opened = false;
    source.onopen = () => {
      if (opened) listeners.forEach((l) => l({ type: "resync" }));
      opened = true;
    };
    source.onerror = () => {
      opened = true;
    };
    for (const type of eventTypes) {
      source.addEventListener(type, (m) => {
        const e = { type, data: JSON.parse((m as MessageEvent).data) } as L8Event;
        listeners.forEach((l) => l(e));
      });
    }
  }

  return {
    mode: "daemon",
    label: new URL(base).host,
    getNode: (addr, depth = 1) =>
      call(`/api/node?addr=${encodeURIComponent(addr)}&depth=${depth}`),
    getJSON: (path) => call(path),
    doOps: async (ops: Op[], actor?: string) =>
      (await call<{ results: Result[] }>("/api/do", { method: "POST", body: JSON.stringify({ ops }) }, actor)).results,
    async raw(path) {
      const res = await fetch(base + path, { headers: { Authorization: headers.Authorization } }).catch(unreachable);
      if (!res.ok) throw new Error((await res.text()).trim() || `${res.status} ${res.statusText}`);
      return res.blob().catch(unreachable);
    },
    fetch(path, init, actor) {
      const h = new Headers(init?.headers);
      h.set("Authorization", headers.Authorization);
      if (actor) h.set("X-Layer8-Actor", actor);
      return fetch(base + path, { ...init, headers: h });
    },
    socket: (path) => new WebSocket(`${base.replace(/^http/, "ws")}${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`),
    subscribe(listener) {
      listeners.add(listener);
      if (!source) open();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          source?.close();
          source = null;
        }
      };
    },
  };
}
