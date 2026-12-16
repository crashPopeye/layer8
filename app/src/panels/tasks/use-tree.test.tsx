import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Addr, Client, L8Event } from "@/lib/types";
import { useTree } from "./use-tree";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("reads the tree once for a burst of node events", async () => {
  const listeners = new Set<(e: L8Event) => void>();
  const base = mockClient();
  const getNode = vi.fn(base.getNode);
  const client: Client = { ...base, getNode, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const reads = () => getNode.mock.calls.filter(([addr]) => addr === "app").length;
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  renderHook(() => useTree(), { wrapper });
  await act(() => vi.runAllTimersAsync());
  expect(reads()).toBe(1);

  const emit = (addrs: Addr[]) => listeners.forEach((l) => l({ type: "node", data: { addrs } }));
  for (let i = 0; i < 5; i++) {
    emit(["task:fix"]);
    await act(() => vi.advanceTimersByTimeAsync(10));
  }
  await act(() => vi.runAllTimersAsync());
  expect(reads()).toBe(2);
});

it("is loaded once the first read settles, also when it fails", async () => {
  const base = mockClient();
  let fail!: (e: Error) => void;
  const client: Client = { ...base, getNode: () => new Promise((_, reject) => (fail = reject)) };
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  const { result } = renderHook(() => useTree(), { wrapper });
  expect(result.current.loaded).toBe(false);
  await act(async () => fail(new Error("daemon down")));
  expect(result.current).toMatchObject({ loaded: true, error: new Error("daemon down") });
});

it("reads the tree again on a resync after a failed read", async () => {
  const listeners = new Set<(e: L8Event) => void>();
  const base = mockClient();
  const getNode = vi.fn(base.getNode).mockRejectedValueOnce(new TypeError("Load failed"));
  const client: Client = { ...base, getNode, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  const { result } = renderHook(() => useTree(), { wrapper });
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(result.current.error?.message).toBe("Load failed");

  listeners.forEach((l) => l({ type: "resync" }));
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(result.current.error).toBeNull();
});

it("keeps the same tree when a read finds nothing new", async () => {
  const listeners = new Set<(e: L8Event) => void>();
  const client: Client = { ...mockClient(), subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  const { result } = renderHook(() => useTree(), { wrapper });
  await act(() => vi.runAllTimersAsync());
  const before = result.current;
  listeners.forEach((l) => l({ type: "node", data: { addrs: ["task:fix"] } }));
  await act(() => vi.runAllTimersAsync());
  expect(result.current).toBe(before);
});

function failingOnce() {
  const base = mockClient(demoSeed);
  const getNode = vi.fn(base.getNode).mockRejectedValueOnce(new Error("daemon down"));
  const client: Client = { ...base, getNode };
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  return { getNode, ...renderHook(() => useTree(), { wrapper }) };
}

it("reads the tree again by itself after a failed read", async () => {
  const { result } = failingOnce();
  await act(() => vi.advanceTimersByTimeAsync(2900));
  expect(result.current.error?.message).toBe("daemon down");
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(result.current.error).toBeNull();
  expect(result.current.tree).not.toEqual([]);
});

it("does not read again after the last subscriber left", async () => {
  const { getNode, unmount } = failingOnce();
  await act(() => vi.advanceTimersByTimeAsync(0));
  unmount();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(getNode).toHaveBeenCalledTimes(1);
});

it("reads once more after a slow read, never two at a time", async () => {
  const listeners = new Set<(e: L8Event) => void>();
  const base = mockClient();
  let reads = 0;
  let running = 0;
  let most = 0;
  const getNode: Client["getNode"] = async (addr, depth) => {
    if (addr !== "app") return base.getNode(addr, depth);
    reads++;
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 5000));
    running--;
    return base.getNode(addr, depth);
  };
  const client: Client = { ...base, getNode, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  renderHook(() => useTree(), { wrapper });
  for (let i = 0; i < 12; i++) {
    listeners.forEach((l) => l({ type: "node", data: { addrs: ["task:fix"] } }));
    await act(() => vi.advanceTimersByTimeAsync(300));
  }
  await act(() => vi.runAllTimersAsync());
  expect({ reads, most }).toEqual({ reads: 2, most: 1 });
});
