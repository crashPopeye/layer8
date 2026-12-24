import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { mockClient } from "./mock";
import { tracked, usePending } from "./pending";
import type { Client, Result } from "./types";

function gated() {
  let open!: (r: Result[]) => void;
  let fail!: (e: Error) => void;
  const client: Client = { ...mockClient(), doOps: () => new Promise((res, rej) => ((open = res), (fail = rej))) };
  return { client: tracked(client), open: (r: Result[] = []) => open(r), fail: (e: Error) => fail(e) };
}

it("reports the running action on its target until it settles", async () => {
  const { client, open } = gated();
  const { result } = renderHook(() => usePending("task:a"));
  let done!: Promise<Result[]>;
  act(() => void (done = client.doOps([{ target: "task:a", action: "next-step" }])));
  expect(result.current).toBe("next-step");
  await act(async () => (open(), await done));
  expect(result.current).toBeNull();
});

it("shows an archive or a removal, but no other action, on the sub-tasks below it", async () => {
  const { client, open } = gated();
  const { result } = renderHook(() => usePending("task:a/b"));
  let done!: Promise<Result[]>;
  act(() => void (done = client.doOps([{ target: "task:a", action: "rename" }])));
  expect(result.current).toBeNull();
  await act(async () => (open(), await done));

  for (const action of ["archive", "remove"]) {
    const next = gated();
    act(() => void (done = next.client.doOps([{ target: "task:a", action }])));
    expect(result.current).toBe(action);
    await act(async () => (next.open(), await done));
    expect(result.current).toBeNull();
  }
});

it("keeps a second action on the same target pending when the first finishes", async () => {
  const first = gated();
  const second = gated();
  const { result } = renderHook(() => usePending("task:a"));
  let a!: Promise<Result[]>, b!: Promise<Result[]>;
  act(() => void (a = first.client.doOps([{ target: "task:a", action: "rename" }])));
  act(() => void (b = second.client.doOps([{ target: "task:a", action: "set-stage" }])));
  await act(async () => (first.open(), await a));
  expect(result.current).toBe("set-stage");
  await act(async () => (second.open(), await b));
  expect(result.current).toBeNull();
});

it("turns a failed request into one failed result per op and clears its targets", async () => {
  const { client, fail } = gated();
  const { result } = renderHook(() => usePending("task:a"));
  let done!: Promise<Result[]>;
  act(() => void (done = client.doOps([{ target: "task:a", action: "archive" }, { target: "task:b", action: "done" }])));
  fail(new Error("Failed to fetch"));
  await act(async () => {
    expect(await done).toEqual([
      { ok: false, addr: "task:a", message: "Failed to fetch" },
      { ok: false, addr: "task:b", message: "Failed to fetch" },
    ]);
  });
  expect(result.current).toBeNull();
});
