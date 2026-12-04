import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Puzzle } from "lucide-react";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ClientProvider } from "@/lib/react";
import { demoSeed, mockClient } from "@/lib/mock";
import "@/panels";
import type { Client } from "@/lib/types";
import { applyPreset, closeActive, Dock, flushLayout, openPanel, Strip } from "./Dock";
import { panel, registerPanel } from "./registry";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  registerPanel({ id: "linear-browser", title: "Linear", icon: Puzzle, component: () => <p>issues</p>, defaultPosition: "right", plugin: "linear" });
});

afterAll(cleanup);

const tab = () => screen.queryAllByRole("tab").filter((t) => t.textContent?.includes("Linear")).pop();

async function openLinear() {
  act(() => openPanel("linear-browser"));
  await screen.findByText("issues");
  return tab()!;
}

it("closes a plugin tab in a right-column group by ✕, middle-click, tab menu and ⌘W", async () => {
  render(
    <ClientProvider client={mockClient(demoSeed)}>
      <Dock />
    </ClientProvider>,
  );
  await screen.findAllByText("Artifacts");

  const linear = await openLinear();
  expect(linear.closest(".dv-groupview")?.textContent).toContain("Artifacts");
  fireEvent.click(within(linear).getByTitle("Close"));
  expect(tab()).toBeUndefined();

  fireEvent(await openLinear(), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
  expect(tab()).toBeUndefined();

  fireEvent.contextMenu(await openLinear());
  fireEvent.click(await screen.findByRole("menuitem", { name: "Close" }));
  expect(tab()).toBeUndefined();

  await openLinear();
  act(closeActive);
  expect(tab()).toBeUndefined();
});

function mount(client: Client = mockClient(demoSeed)) {
  cleanup();
  render(
    <ClientProvider client={client}>
      <Strip />
      <Dock />
    </ClientProvider>,
  );
  return screen.findAllByText("Artifacts");
}

const strip = () => screen.getByRole("tablist", { name: "Tabs" });
const welcome = () => within(strip()).queryAllByRole("tab").find((t) => t.textContent?.includes("Welcome"));

it("keeps Welcome in the center whatever opens it", async () => {
  await mount();
  act(() => openPanel("welcome", "right"));
  expect(welcome()).toBeDefined();

  fireEvent.contextMenu(welcome()!);
  expect((await screen.findByRole("menuitem", { name: "Move to the right" })).getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("menuitem", { name: "Pop out" }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });

  const artifacts = screen.getAllByRole("tab").filter((t) => t.textContent?.includes("Artifacts")).pop()!;
  fireEvent.contextMenu(artifacts);
  expect((await screen.findByRole("menuitem", { name: "Move to the center" })).getAttribute("aria-disabled")).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
});

it("offers Welcome in the strip's + menu only", async () => {
  await mount();
  const adds = screen.getAllByTitle("Open a tab");
  const stripAdd = adds.find((b) => !b.closest(".dv-groupview"))!;
  const rightAdd = adds.find((b) => b.closest(".dv-groupview"))!;

  fireEvent.pointerDown(rightAdd, { button: 0, ctrlKey: false });
  await screen.findByRole("menuitem", { name: /New session/ });
  expect(screen.queryByRole("menuitem", { name: "Welcome" })).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });

  fireEvent.pointerDown(stripAdd, { button: 0, ctrlKey: false });
  expect(await screen.findByRole("menuitem", { name: "Welcome" })).toBeDefined();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
});

it("moves Welcome back to the center when a saved layout has it on the right", async () => {
  const client = mockClient(demoSeed);
  const doOps = client.doOps.bind(client);
  let saved: unknown;
  client.doOps = (ops) => {
    if (ops[0]?.action === "save-layout") saved = (ops[0].args as { layout?: unknown }).layout;
    return doOps(ops);
  };
  await mount(client);
  const def = panel("welcome")!;
  const unrestricted = registerPanel({ ...def, areas: undefined });
  act(() => openPanel("welcome", "right"));
  expect(welcome()).toBeUndefined();
  await act(flushLayout);
  unrestricted();
  registerPanel(def);

  act(() => applyPreset("saved", saved));
  expect(welcome()).toBeDefined();
});

/** Drags id over the strip and drops it there, returning whether the strip took it. */
const dropOnStrip = (id: string) => {
  const dataTransfer = { types: ["application/x-layer8-tab"], getData: () => id };
  const taken = !fireEvent.dragOver(strip(), { dataTransfer });
  fireEvent.drop(strip(), { dataTransfer });
  return taken;
};
const inStrip = (title: string) => within(strip()).queryAllByRole("tab").some((t) => t.textContent?.includes(title));

it("moves a right-column tab dropped on the strip into the center", async () => {
  await mount();
  expect(inStrip("Artifacts")).toBe(false);
  act(() => void expect(dropOnStrip("artifacts")).toBe(true));
  expect(inStrip("Artifacts")).toBe(true);
});

it("refuses a strip drop of a panel that may not sit in the center", async () => {
  await mount();
  const off = registerPanel({ id: "right-only", title: "Right only", icon: Puzzle, component: () => <p>right only</p>, defaultPosition: "right", areas: ["right"] });
  act(() => openPanel("right-only"));
  await screen.findByText("right only");
  act(() => void expect(dropOnStrip("right-only")).toBe(false));
  expect(inStrip("Right only")).toBe(false);
  off();
});
