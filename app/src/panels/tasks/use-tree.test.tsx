import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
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
  await act(() => vi.runAllTimersAsync());
  expect(result.current.error?.message).toBe("Load failed");

  listeners.forEach((l) => l({ type: "resync" }));
  await act(() => vi.runAllTimersAsync());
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
