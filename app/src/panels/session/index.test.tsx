import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Client, L8Event } from "@/lib/types";
import { SessionTab, useTranscript } from "./index";
import type { SessionEvent } from "./model";

const resized: (() => void)[] = [];
globalThis.ResizeObserver = class {
  constructor(private cb: () => void) {}
  observe() {
    resized.push(this.cb);
  }
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(cleanup);

it("opens a session on its last message and stays there when the tab is shown again", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
  ]);
  const [r] = await client.doOps([{ target: "task:uploads", action: "start-session", args: { prompt: "Rate-limit uploads" } }]);
  const { container } = render(
    <ClientProvider client={client}>
      <SessionTab session={r.addr} task="task:uploads" />
    </ClientProvider>,
  );
  const scroller = await waitFor(() => {
    const el = container.querySelector<HTMLElement>(".transcript");
    if (!el) throw new Error("no transcript yet");
    return el;
  });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1200 });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 300 });

  scroller.scrollTop = 0;
  act(() => resized.forEach((cb) => cb()));

  expect(scroller.scrollTop).toBe(1200);
});

it("catches up on events a dropped stream missed when it reconnects", async () => {
  const stored: SessionEvent[] = [{ id: 1, type: "user", data: { id: "m1", text: "Rate-limit uploads" } }];
  const listeners = new Set<(e: L8Event) => void>();
  const client = {
    getJSON: async (path: string) => ({ events: stored.filter((e) => e.id! > Number(/after=(\d+)/.exec(path)![1])) }),
    subscribe: (l: (e: L8Event) => void) => (listeners.add(l), () => listeners.delete(l)),
  } as unknown as Client;
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  const { result } = renderHook(() => useTranscript("session:abcd1234"), { wrapper });
  await waitFor(() => expect(result.current.lastId).toBe(1));

  stored.push({ id: 2, type: "user", data: { id: "m2", text: "Use a token bucket" } });
  stored.push({ id: 3, type: "text", data: { text: "On it." } });
  act(() => listeners.forEach((l) => l({ type: "resync" })));

  await waitFor(() => expect(result.current.items.map((it) => it.kind)).toEqual(["user", "user", "text"]));
});
