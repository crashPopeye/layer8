import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { SessionTab } from "./index";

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
