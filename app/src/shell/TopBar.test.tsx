import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setFocus } from "@/lib/focus";
import { ClientProvider } from "@/lib/react";
import type { Client, Node as L8Node } from "@/lib/types";
import { getChrome } from "./chrome";
import { TopBar } from "./TopBar";

const titles: Record<string, string> = { "task:a": "Rate limits" };
const fields: Record<string, Record<string, unknown>> = {
  "task:a": { link: { url: "https://linear.app/x/ENG-482", label: "ENG-482" } },
  "session:s1": { shortcuts: [{ label: "Spec", url: "https://notion.so/spec" }] },
  "ui:settings": { shortcuts: [{ label: "{link.label}", on: "task", when: "link", url: "{link.url}" }] },
};

const client: Client = {
  mode: "mock",
  label: "test",
  getNode: async (addr) =>
    ({ addr, kind: addr.split(":")[0], title: titles[addr] ?? addr, fields: fields[addr] ?? {}, children: [], actions: [] }) as L8Node,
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

it("holds the tab strip with its + menu, and the focused session's then task's shortcuts instead of its title", async () => {
  act(() => setFocus("session:s1", "task:a"));
  show();
  expect(screen.getByRole("tablist", { name: "Tabs" })).toBeTruthy();
  expect(screen.getByTitle("Open a tab")).toBeTruthy();
  const issue = await screen.findByText("ENG-482");
  const spec = await screen.findByText("Spec");
  expect(spec.compareDocumentPosition(issue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText("Rate limits")).toBeNull();
});

it("toggles the sidebar and the right panels", () => {
  show();
  fireEvent.click(screen.getByTitle("Hide the sidebar"));
  expect(getChrome().sidebar).toBe(false);
  fireEvent.click(screen.getByTitle("Hide the right panels"));
  expect(getChrome().inspector).toBe(false);
  fireEvent.click(screen.getByTitle("Show the sidebar"));
  expect(getChrome().sidebar).toBe(true);
});

it("has no workflow control", () => {
  act(() => setFocus("task:a"));
  show();
  expect(screen.queryByLabelText(/workflow/i)).toBeNull();
  expect(screen.queryByTitle(/Autopilot/)).toBeNull();
});
