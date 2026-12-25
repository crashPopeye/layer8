import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Composer } from "@/panels/session/composer";
import { Palette, setPaletteOpen } from "@/shell/Palette";
import { useCtrlBracketEscape } from "./escape";
import { demoSeed, mockClient } from "./mock";
import { ClientProvider, useNode } from "./react";
import type { Client } from "./types";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

let stop = () => {};
afterEach(() => {
  stop();
  act(() => setPaletteOpen(false));
  cleanup();
});

function Keys() {
  useCtrlBracketEscape();
  return useNode("ui:settings", 0).node ? <i data-testid="loaded" /> : null;
}

/** Renders the hook beside children, and collects the keys that reach the document with their targets. */
async function setup(client: Client, children: React.ReactNode) {
  render(
    <ClientProvider client={client}>
      <Keys />
      {children}
    </ClientProvider>,
  );
  await screen.findByTestId("loaded");
  const seen: [string, EventTarget | null][] = [];
  const on = (e: KeyboardEvent) => seen.push([e.key, e.target]);
  document.addEventListener("keydown", on);
  stop = () => document.removeEventListener("keydown", on);
  return seen;
}

const bracket = (el: Element) => fireEvent.keyDown(el, { key: "[", ctrlKey: true });

it("turns ⌃[ into Escape on the same target", async () => {
  const seen = await setup(mockClient(), <input aria-label="field" />);
  const field = screen.getByLabelText("field");
  expect(bracket(field)).toBe(false);
  expect(seen).toEqual([["Escape", field]]);
});

it.each([
  ["a terminal", <div className="xterm"><textarea aria-label="field" /></div>, {}],
  ["a shortcut being recorded", <button data-records-keys aria-label="field" />, {}],
  ["a window shortcut on the same key", <input aria-label="field" />, { keys: { "new-task": "⌃[" } }],
  ["the page when vim-style keys are off", <input aria-label="field" />, { vimKeys: false }],
])("leaves ⌃[ to %s", async (_, child, ui) => {
  const seen = await setup(mockClient([], ui), child);
  const field = screen.getByLabelText("field");
  expect(bracket(field)).toBe(true);
  expect(seen).toEqual([["[", field]]);
});

it("closes the palette", async () => {
  await setup(mockClient(demoSeed), <Palette />);
  act(() => setPaletteOpen(true));
  bracket(await screen.findByPlaceholderText("Type a command or search…"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("leaves the message box with vim mode off, then interrupts", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    { target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } },
  ]);
  const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
  const doOps = vi.spyOn(client, "doOps");
  await setup(client, <Composer task="task:uploads" session={session} sessions={[]} />);
  await screen.findByTitle("Interrupt (Esc Esc)");
  const box = screen.getByLabelText("Message");
  box.focus();
  bracket(box);
  expect(document.activeElement).not.toBe(box);
  const interrupts = () => doOps.mock.calls.filter(([ops]) => ops.some((op) => op.action === "interrupt"));
  expect(interrupts()).toEqual([]);
  bracket(document.body);
  await waitFor(() => expect(interrupts()).toHaveLength(1));
});
