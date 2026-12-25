import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { useVimKeys } from "@/lib/nav";
import { ClientProvider, useNode } from "@/lib/react";
import type { Client, L8Event } from "@/lib/types";
import { SessionTab, useTranscript } from "./index";
import type { SessionEvent } from "./model";
import { showTerminal } from "./terminal-store";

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

it("stays on the last message when its items grow after it pinned there", async () => {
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
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 300 });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 1200 });
  act(() => resized.forEach((cb) => cb()));
  expect(scroller.scrollTop).toBe(1200);

  Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2400 });
  fireEvent.scroll(scroller);
  act(() => resized.forEach((cb) => cb()));

  expect(scroller.scrollTop).toBe(2400);
});

/** Renders a session in a pane with the vim keys on, its transcript at the end of 1200 px in a box of 300 px and focused. */
async function vimTranscript() {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
  ]);
  const [r] = await client.doOps([{ target: "task:uploads", action: "start-session", args: { prompt: "Rate-limit uploads" } }]);
  function Pane({ children }: { children: ReactNode }) {
    useVimKeys();
    const loaded = !!useNode("ui:settings", 0).node;
    return (
      <div data-nav-pane data-testid={loaded ? "loaded" : undefined}>
        {children}
      </div>
    );
  }
  const { container, findByTestId } = render(
    <ClientProvider client={client}>
      <Pane>
        <SessionTab session={r.addr} task="task:uploads" />
      </Pane>
    </ClientProvider>,
  );
  await findByTestId("loaded");
  const scroller = await waitFor(() => {
    const el = container.querySelector<HTMLElement>(".transcript");
    if (!el) throw new Error("no transcript yet");
    return el;
  });
  const grow = (height: number) => {
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: height });
    act(() => resized.forEach((cb) => cb()));
  };
  const press = (key: string, init: KeyboardEventInit = {}) => {
    scroller.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
    fireEvent.scroll(scroller);
  };
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 300 });
  grow(1200);
  expect(scroller.scrollTop).toBe(1200);
  scroller.focus();
  return { scroller, grow, press };
}

it("scrolls to the top with gg and pins to the last message again with G", async () => {
  const { scroller, grow, press } = await vimTranscript();

  press("g");
  press("g");
  expect(scroller.scrollTop).toBe(0);
  grow(2400);
  expect(scroller.scrollTop).toBe(0);

  press("G");
  expect(scroller.scrollTop).toBe(2400);
  grow(3600);
  expect(scroller.scrollTop).toBe(3600);
});

it("stops following with ⌃u and follows again when ⌃d comes back to the end", async () => {
  const { scroller, grow, press } = await vimTranscript();
  // jsdom does not limit scrollTop: start at the real end, 1200 - 300.
  scroller.scrollTop = 900;

  press("u", { ctrlKey: true });
  expect(scroller.scrollTop).toBe(750);
  grow(1210);
  expect(scroller.scrollTop).toBe(750);

  press("d", { ctrlKey: true });
  expect(scroller.scrollTop).toBe(900);
  grow(2400);
  expect(scroller.scrollTop).toBe(2400);
});

it("answers an approval with A only in a session in sight", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const client = mockClient([
      { target: "app", action: "add-project", args: { path: "/src/api" } },
      { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    ]);
    const start = (prompt: string) => client.doOps([{ target: "task:uploads", action: "start-session", args: { prompt } }]).then(([r]) => r.addr);
    const [shown, hidden] = [await start("Rate-limit uploads"), await start("Retry webhooks")];
    const { container } = render(
      <ClientProvider client={client}>
        <div data-testid="shown">
          <SessionTab session={shown} task="task:uploads" />
        </div>
        <div data-testid="hidden" style={{ visibility: "hidden" }}>
          <SessionTab session={hidden} task="task:uploads" />
        </div>
      </ClientProvider>,
    );
    const allow = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"] button`)].some((b) => /^Allow/.test(b.textContent ?? ""));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await waitFor(() => expect([allow("shown"), allow("hidden")]).toEqual([true, true]));

    fireEvent.keyDown(window, { key: "a" });
    await act(() => vi.advanceTimersByTimeAsync(500));

    await waitFor(() => expect([allow("shown"), allow("hidden")]).toEqual([false, true]));
  } finally {
    vi.useRealTimers();
  }
});

it("allows with A, always allows with ⇧A and denies with D", async () => {
  const node = { addr: "session:abcd1234", kind: "session", title: "Uploads", status: "waiting", fields: { status: "waiting", approvals: [{ id: 7, tool: "Bash" }] }, children: [], actions: [] };
  const base = mockClient([]);
  const doOps = vi.fn(async (ops: unknown[]) => ops.map(() => ({ ok: true })));
  const client = {
    ...base,
    getNode: async (addr: string, depth: 0 | 1 | 2) => (addr === node.addr ? node : base.getNode(addr as "app", depth)),
    getJSON: async () => ({ events: [] }),
    doOps,
  } as unknown as Client;
  const { container } = render(
    <ClientProvider client={client}>
      <SessionTab session="session:abcd1234" task="task:uploads" />
    </ClientProvider>,
  );
  await waitFor(() => expect(container.querySelector(".transcript")).toBeTruthy());

  // Caps lock sends "A" without shift: it must stay a plain allow.
  for (const init of [{ key: "a" }, { key: "A" }, { key: "A", shiftKey: true }, { key: "d" }]) await act(async () => void fireEvent.keyDown(window, init));

  const sent = doOps.mock.calls.map(([[op]]) => op as { action: string; args: unknown });
  expect(sent.map((op) => [op.action, op.args])).toEqual([
    ["allow", { approval: 7 }],
    ["allow", { approval: 7 }],
    ["allow", { approval: 7, always: true }],
    ["deny", { approval: 7 }],
  ]);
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

it("folds the live events of one animation frame in a single render", async () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  const listeners = new Set<(e: L8Event) => void>();
  const client = {
    getJSON: async () => ({ events: [] }),
    subscribe: (l: (e: L8Event) => void) => (listeners.add(l), () => listeners.delete(l)),
  } as unknown as Client;
  const wrapper = ({ children }: { children: ReactNode }) => <ClientProvider client={client}>{children}</ClientProvider>;
  let renders = 0;
  const { result } = renderHook(() => (renders++, useTranscript("session:abcd1234")), { wrapper });
  await waitFor(() => expect(listeners.size).toBe(1));
  await act(async () => {});
  const before = renders;

  act(() => {
    for (let i = 0; i < 100; i++)
      listeners.forEach((l) => l({ type: "session", data: { session: "abcd1234", events: [{ type: "text", partial: true, data: { text: "x" } }] } } as L8Event));
  });
  expect(renders).toBe(before);
  expect(frames).toHaveLength(1);

  act(() => frames.shift()!(0));
  expect(renders).toBe(before + 1);
  expect(result.current.items).toMatchObject([{ kind: "text", text: "x".repeat(100), streaming: true }]);
  vi.unstubAllGlobals();
});

it("shows the task's terminal pane under the chat until its header button hides it", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Pane", slug: "pane" } },
  ]);
  const [r] = await client.doOps([{ target: "task:pane", action: "start-session", args: { prompt: "go" } }]);
  render(
    <ClientProvider client={client}>
      <SessionTab session={r.addr} task="task:pane" />
    </ClientProvider>,
  );
  const toggle = await screen.findByTitle("Toggle terminal");
  expect(screen.queryByRole("separator")).toBeNull();

  act(() => showTerminal("task:pane", "terminal:x"));
  expect(screen.getByRole("separator")).toBeTruthy();
  expect(screen.getByText("Terminals need the layer8 daemon.")).toBeTruthy();
  expect(toggle.getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(screen.getByTitle("Hide terminal"));
  expect(screen.queryByRole("separator")).toBeNull();
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
});

it("never shows the terminal pane on an archived task", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Old", slug: "old" } },
    { target: "task:old", action: "archive" },
  ]);
  showTerminal("task:old", "terminal:y");
  render(
    <ClientProvider client={client}>
      <SessionTab session={null} task="task:old" />
    </ClientProvider>,
  );
  await screen.findByText("Reopen task");
  expect(screen.queryByRole("separator")).toBeNull();
});
