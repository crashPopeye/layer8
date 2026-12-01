import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ClientProvider } from "@/lib/react";
import type { Client, Node } from "@/lib/types";
import { Footer } from "./Footer";
import { registerSegment } from "./statusbar/registry";

function clientWith(statusBar: unknown): Client {
  return {
    mode: "mock",
    label: "test",
    getNode: async (addr) =>
      ({ addr, kind: addr.split(":")[0], title: addr, fields: addr === "ui:settings" ? { statusBar } : {}, children: [], actions: [] }) as Node,
    getJSON: async () => {
      throw new Error("unused");
    },
    raw: async () => {
      throw new Error("unused");
    },
    doOps: async (batch) => batch.map((op) => ({ ok: true, addr: op.target })),
    subscribe: () => () => {},
  };
}

registerSegment({ id: "one", title: "One", component: () => <span>first</span> });
registerSegment({ id: "two", title: "Two", component: () => <span>second</span> });
registerSegment({ id: "empty", title: "Empty", component: () => null });
registerSegment({
  id: "boom",
  title: "Boom",
  component: () => {
    throw new Error("no light");
  },
});

afterEach(cleanup);

function show(statusBar: unknown) {
  const { container } = render(
    <ClientProvider client={clientWith(statusBar)}>
      <Footer />
    </ClientProvider>,
  );
  return container.querySelector("footer")!;
}

it("shows the default segments in order when no layout is saved", async () => {
  const footer = show(null);
  await screen.findByText("mock mode: no daemon");
  const text = footer.textContent!;
  const at = (s: string) => text.indexOf(s);
  expect(at("everything")).toBeGreaterThanOrEqual(0);
  expect(at("everything")).toBeLessThan(at("allow · deny"));
  expect(at("allow · deny")).toBeLessThan(at("running"));
  expect(at("running")).toBeLessThan(at("mock mode"));
  expect(footer.querySelector("button")).toBeTruthy();
});

it("shows only the saved segments, in order, skipping unknown ids and empty segments", async () => {
  const footer = show({ left: ["two", "gone", "empty"], right: ["one"] });
  await screen.findByText("second");
  const [left, right] = footer.children;
  expect(left.innerHTML).toBe("<span>second</span>");
  expect(right.innerHTML).toBe("<span>first</span>");
  expect(footer.textContent).not.toContain("running");
});

it("shows a warning for a segment that throws while the others still render", async () => {
  const footer = show({ left: ["boom", "one"], right: [] });
  await screen.findByText("first");
  expect(footer.querySelector('[title="Boom: no light"]')).toBeTruthy();
});
