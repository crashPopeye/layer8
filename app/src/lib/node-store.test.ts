import { afterEach, expect, it, vi } from "vitest";
import { Unreachable } from "./client";
import { mockClient } from "./mock";
import { nodeStore } from "./node-store";
import type { Addr, Client, L8Event } from "./types";

const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

function setup() {
  const listeners = new Set<(e: L8Event) => void>();
  let title = "api";
  const getNode = vi.fn(async (addr: Addr) => ({ addr, kind: "project", title, children: [], actions: [] }));
  const client: Client = { ...mockClient(), getNode, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const emit = (addrs: Addr[]) => listeners.forEach((l) => l({ type: "node", data: { addrs } }));
  return { getNode, listeners, emit, rename: (t: string) => (title = t), store: nodeStore(client) };
}

it("shares one read between subscribers of the same addr and depth", async () => {
  const { getNode, store } = setup();
  [1, 2, 3].forEach(() => store.subscribe("project:api", 1, () => {}));
  await settle();
  expect(getNode).toHaveBeenCalledTimes(1);
  expect(store.get("project:api", 1).node?.title).toBe("api");
});

it("reads again once per node event naming the addr", async () => {
  const { getNode, emit, store } = setup();
  store.subscribe("project:api", 1, () => {});
  store.subscribe("project:api", 1, () => {});
  await settle();
  emit(["project:web"]);
  emit(["app", "project:api"]);
  await settle();
  expect(getNode).toHaveBeenCalledTimes(2);
});

it("keeps the same state while the node reads the same, and replaces it when it changes", async () => {
  const { emit, rename, store } = setup();
  const notify = vi.fn();
  store.subscribe("project:api", 1, notify);
  await settle();
  const first = store.get("project:api", 1);

  emit(["project:api"]);
  await settle();
  expect(store.get("project:api", 1)).toBe(first);
  expect(notify).toHaveBeenCalledTimes(1);

  rename("gateway");
  emit(["project:api"]);
  await settle();
  expect(store.get("project:api", 1).node?.title).toBe("gateway");
  expect(notify).toHaveBeenCalledTimes(2);
});

it("stops listening when the last subscriber leaves", async () => {
  const { getNode, listeners, emit, store } = setup();
  const offs = [store.subscribe("project:api", 1, () => {}), store.subscribe("project:api", 1, () => {})];
  await settle();
  offs.forEach((off) => off());
  emit(["project:api"]);
  await settle();
  expect(listeners.size).toBe(0);
  expect(getNode).toHaveBeenCalledTimes(1);
});

it("reads again by itself after the daemon could not be reached", async () => {
  vi.useFakeTimers();
  const { getNode, store } = setup();
  getNode.mockRejectedValueOnce(new Unreachable());
  store.subscribe("project:api", 1, () => {});
  await vi.advanceTimersByTimeAsync(0);
  expect(store.get("project:api", 1).error).toBeInstanceOf(Unreachable);
  await vi.advanceTimersByTimeAsync(3000);
  expect(store.get("project:api", 1)).toMatchObject({ error: null, node: { title: "api" } });
});

it("does not read again after the daemon answered with an error", async () => {
  vi.useFakeTimers();
  const { getNode, store } = setup();
  getNode.mockRejectedValueOnce(new Error("not found: project:api"));
  store.subscribe("project:api", 1, () => {});
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getNode).toHaveBeenCalledTimes(1);
});

it("does not read again once the last subscriber left", async () => {
  vi.useFakeTimers();
  const { getNode, store } = setup();
  getNode.mockRejectedValue(new Unreachable());
  const off = store.subscribe("project:api", 1, () => {});
  await vi.advanceTimersByTimeAsync(0);
  off();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getNode).toHaveBeenCalledTimes(1);
});
