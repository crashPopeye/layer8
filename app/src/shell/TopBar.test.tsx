import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setFocus } from "@/lib/focus";
import { ClientProvider } from "@/lib/react";
import type { Client, Node } from "@/lib/types";
import { getChrome } from "./chrome";
import { TopBar } from "./TopBar";

const titles: Record<string, string> = { "task:a": "Rate limits" };

const client: Client = {
  mode: "mock",
  label: "test",
  getNode: async (addr) => ({ addr, kind: addr.split(":")[0], title: titles[addr] ?? addr, children: [], actions: [] }) as Node,
  getJSON: async () => {
    throw new Error("unused");
  },
  raw: async () => {
    throw new Error("unused");
  },
  doOps: async (batch) => batch.map((op) => ({ ok: true, addr: op.target })),
  subscribe: () => () => {},
};

afterEach(() => {
  cleanup();
  act(() => setFocus("app"));
});

function show() {
  render(
    <ClientProvider client={client}>
      <TopBar />
    </ClientProvider>,
  );
}

it("shows the focused session's task, without tabs or breadcrumb", async () => {
  act(() => setFocus("session:s1", "task:a"));
  show();
  expect(await screen.findByText("Rate limits")).toBeTruthy();
  expect(screen.queryAllByRole("tab")).toEqual([]);
  expect(screen.queryByText("layer8")).toBeNull();
});

it("toggles the sidebar and the inspector", () => {
  show();
  fireEvent.click(screen.getByTitle("Hide the sidebar"));
  expect(getChrome().sidebar).toBe(false);
  fireEvent.click(screen.getByTitle("Hide the inspector"));
  expect(getChrome().inspector).toBe(false);
  fireEvent.click(screen.getByTitle("Show the sidebar"));
  expect(getChrome().sidebar).toBe(true);
});
