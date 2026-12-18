import { afterEach, describe, expect, it, vi } from "vitest";
import { httpClient, NotFound, Unreachable } from "./client";
import type { L8Event } from "./types";

class FakeEventSource {
  static last: FakeEventSource;
  handlers = new Map<string, (m: MessageEvent) => void>();
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, h: (m: MessageEvent) => void) {
    this.handlers.set(type, h);
  }
  close() {
    this.closed = true;
  }
  send(type: string, data: unknown) {
    this.handlers.get(type)?.({ data: JSON.stringify(data) } as MessageEvent);
  }
}

function fakeFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

const info = { url: "http://127.0.0.1:7979/", token: "s3cret" };

afterEach(() => vi.unstubAllGlobals());

describe("httpClient", () => {
  it("reads a node with the token, the user actor and depth", async () => {
    const node = { addr: "project:api", kind: "project", title: "api", fields: {}, children: [], actions: [] };
    const fetch = fakeFetch(200, node);
    expect(await httpClient(info).getNode("project:api", 2)).toEqual(node);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:7979/api/node?addr=project%3Aapi&depth=2");
    expect(init!.headers).toMatchObject({ Authorization: "Bearer s3cret", "X-Layer8-Actor": "user" });
  });

  it("posts ops and returns their results", async () => {
    const fetch = fakeFetch(200, { results: [{ ok: true, addr: "project:api" }] });
    const ops = [{ target: "app", action: "add-project", args: { path: "/src/api" } }];
    expect(await httpClient(info).doOps(ops)).toEqual([{ ok: true, addr: "project:api" }]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:7979/api/do");
    expect(init!.method).toBe("POST");
    expect(JSON.parse(init!.body as string)).toEqual({ ops });
  });

  it("reads other JSON endpoints with the token", async () => {
    const fetch = fakeFetch(200, { files: [] });
    expect(await httpClient(info).getJSON("/api/diff?task=task%3Ax&mode=all")).toEqual({ files: [] });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:7979/api/diff?task=task%3Ax&mode=all");
    expect(init!.headers).toMatchObject({ Authorization: "Bearer s3cret" });
  });

  it("fetches a raw response with the token and the actor, keeping the caller's headers", async () => {
    const fetch = fakeFetch(409, { error: "not connected: acme" });
    const init = { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer stolen" }, body: "{}" };
    const res = await httpClient(info).fetch!("/api/connections/6f1c2a9e/graphql", init, "plugin:6f1c2a9e");
    expect(res.status).toBe(409);
    const [url, sent] = fetch.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:7979/api/connections/6f1c2a9e/graphql");
    const h = sent!.headers as Headers;
    expect([h.get("Authorization"), h.get("X-Layer8-Actor"), h.get("Content-Type"), sent!.method]).toEqual([
      "Bearer s3cret",
      "plugin:6f1c2a9e",
      "application/json",
      "POST",
    ]);
  });

  it("throws the daemon's error message", async () => {
    fakeFetch(404, { error: "not found: task:nope" });
    await expect(httpClient(info).getNode("task:nope")).rejects.toThrow("not found: task:nope");
  });

  it("says a node is not found when the daemon answers 404", async () => {
    fakeFetch(404, { error: "not found: terminal:gone" });
    const err = await httpClient(info).getNode("terminal:gone").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFound);
    expect((err as Error).message).toBe("not found: terminal:gone");
  });

  it("keeps other errors apart from not found", async () => {
    fakeFetch(409, { error: "not available right now" });
    const err = await httpClient(info).getNode("task:busy").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(NotFound);
    expect((err as Error).message).toBe("not available right now");
  });

  it("says the daemon can't be reached when a request gets no response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Load failed"))));
    const client = httpClient(info);
    await expect(client.getNode("app")).rejects.toThrow(Unreachable);
    await expect(client.raw("/api/file")).rejects.toThrow("Can't reach the layer8 daemon");
  });

  it("says the daemon can't be reached when a response is cut off", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"addr":"app","chil', { status: 200 })));
    await expect(httpClient(info).getNode("app")).rejects.toThrow(Unreachable);
  });

  it("delivers typed SSE events and closes the stream after the last listener", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const client = httpClient(info);
    const seen: L8Event[] = [];
    const off = client.subscribe((e) => seen.push(e));
    const es = FakeEventSource.last;
    expect(es.url).toBe("http://127.0.0.1:7979/api/events?token=s3cret");

    es.send("node", { addrs: ["app", "project:api"] });
    es.send("ui", { verb: "open-panel", panel: "changes" });
    expect(seen).toEqual([
      { type: "node", data: { addrs: ["app", "project:api"] } },
      { type: "ui", data: { verb: "open-panel", panel: "changes" } },
    ]);

    off();
    expect(es.closed).toBe(true);
  });

  it("signals a resync when the stream reconnects, not when it first opens", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const client = httpClient(info);
    const seen: L8Event[] = [];
    client.subscribe((e) => seen.push(e));
    const es = FakeEventSource.last;
    es.onopen?.();
    expect(seen).toEqual([]);
    es.onopen?.();
    expect(seen).toEqual([{ type: "resync" }]);
  });

  it("signals a resync when the stream opens after failing, as when the daemon restarts before it first connects", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const client = httpClient(info);
    const seen: L8Event[] = [];
    client.subscribe((e) => seen.push(e));
    const es = FakeEventSource.last;
    es.onerror?.();
    es.onopen?.();
    expect(seen).toEqual([{ type: "resync" }]);
  });
});
