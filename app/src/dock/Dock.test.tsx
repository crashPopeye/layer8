import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Puzzle } from "lucide-react";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ClientProvider } from "@/lib/react";
import { demoSeed, mockClient } from "@/lib/mock";
import "@/panels";
import type { Client } from "@/lib/types";
import { applyPreset, closeActive, cycleTab, Dock, flushLayout, groupPanes, openPanel, Strip } from "./Dock";
import { useVimKeys } from "@/lib/nav";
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

it("pins a panel to the sidebar and unpins it from its tab menu, except the ones the menu already lists", async () => {
  const client = mockClient(demoSeed);
  const pinned = async () => (await client.getNode("ui:settings", 0)).fields?.pinnedPanels;
  await mount(client);

  fireEvent.contextMenu(await openLinear());
  fireEvent.click(await screen.findByRole("menuitem", { name: "Pin to sidebar" }));
  await waitFor(async () => expect(await pinned()).toEqual(["linear-browser"]));

  fireEvent.contextMenu(tab()!);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Unpin from sidebar" }));
  await waitFor(async () => expect(await pinned()).toEqual([]));

  act(() => openPanel("workflows"));
  fireEvent.contextMenu(screen.getAllByRole("tab").find((t) => t.textContent?.includes("Workflows"))!);
  await screen.findByRole("menuitem", { name: "Close" });
  expect(screen.queryByRole("menuitem", { name: /sidebar/ })).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  act(closeActive);
});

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

const inStrip = (title: string) => within(strip()).queryAllByRole("tab").some((t) => t.textContent?.includes(title));
const stripTab = (title: string) => within(strip()).getAllByRole("tab").find((t) => t.textContent?.includes(title))!;
const pane = (side: "center" | "right") => [...document.querySelectorAll(".dv-groupview")].find((g) => g.textContent?.includes("Artifacts") === (side === "right"))!;

/** Drags from with the pointer onto the element at to, at height y of a 400 px pane. */
function drag(from: Element, to: Element, y = 100) {
  document.elementFromPoint = () => to;
  Element.prototype.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 400, width: 100, height: 400, x: 0, y: 0, toJSON: () => ({}) });
  fireEvent.pointerDown(from, { button: 0, clientX: 0, clientY: y, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 10, clientY: y, pointerId: 1 });
  fireEvent.pointerUp(document, { clientX: 10, clientY: y, pointerId: 1 });
}

async function mountWithLinear() {
  await mount();
  act(() => openPanel("welcome"));
  act(() => openPanel("linear-browser", "center"));
  await screen.findByText("issues");
}

it("moves a strip tab dragged onto a right-column pane there", async () => {
  await mountWithLinear();
  act(() => drag(stripTab("Linear"), pane("right")));
  expect(inStrip("Linear")).toBe(false);
  expect(pane("right").textContent).toContain("Linear");
});

it("splits the center down when a strip tab is dropped on its lower band", async () => {
  await mountWithLinear();
  act(() => drag(stripTab("Linear"), pane("center"), 300));
  expect(inStrip("Linear")).toBe(true);
  expect(stripTab("Welcome").dataset.state).toBe("visible");
});

it("splits the center down when a strip tab is dropped on the lower band of the content it shows", async () => {
  await mountWithLinear();
  const content = screen.getByText("issues");
  expect(pane("center").contains(content)).toBe(false);
  act(() => drag(stripTab("Linear"), content, 300));
  expect(stripTab("Welcome").dataset.state).toBe("visible");
});

it("activates a strip tab pressed without moving, and moves nothing", async () => {
  await mountWithLinear();
  const welcome = stripTab("Welcome");
  fireEvent.pointerDown(welcome, { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerUp(document, { clientX: 0, clientY: 0 });
  fireEvent.click(welcome);
  expect(stripTab("Welcome").getAttribute("aria-selected")).toBe("true");
  expect(inStrip("Linear")).toBe(true);
});

it("keeps Welcome in the center when dragged onto the right column", async () => {
  await mountWithLinear();
  act(() => drag(stripTab("Welcome"), pane("right")));
  expect(inStrip("Welcome")).toBe(true);
});

it("reorders a strip tab dropped on the strip", async () => {
  await mountWithLinear();
  const order = () => within(strip()).getAllByRole("tab").map((t) => (t.textContent?.includes("Linear") ? "Linear" : t.textContent?.includes("Welcome") ? "Welcome" : "other"));
  expect(order().indexOf("Linear")).toBeGreaterThan(order().indexOf("Welcome"));
  act(() => drag(stripTab("Linear"), strip(), 10));
  expect(order()[0]).toBe("Linear");
});

it("moves a right-column tab dragged by dockview onto the strip into the center", async () => {
  await mount();
  const artifacts = screen.getAllByRole("tab").filter((t) => t.textContent?.includes("Artifacts")).pop()!;
  const header = artifacts.closest(".dv-tab")!;
  document.elementFromPoint = () => strip();
  document.elementsFromPoint = () => [strip()];
  fireEvent.pointerDown(header, { button: 0, clientX: 0, clientY: 0, pointerId: 2, pointerType: "mouse", isPrimary: true });
  for (const x of [5, 20, 40]) fireEvent.pointerMove(header, { clientX: x, clientY: 0, pointerId: 2, pointerType: "mouse", isPrimary: true });
  fireEvent.pointerUp(header, { clientX: 40, clientY: 0, pointerId: 2, pointerType: "mouse", isPrimary: true });
  expect(inStrip("Artifacts")).toBe(true);
});

/** The title of the tab shown in the right column's group. */
const shownRight = () => document.querySelector('.dv-groupview .dv-active-tab')?.textContent ?? "";
/** The shown pane of the group whose tab bar lists Artifacts. */
const rightPane = () => {
  const group = [...document.querySelectorAll(".dv-groupview")].find((g) => g.textContent?.includes("Artifacts"));
  return groupPanes().find((p) => group?.contains(p)) ?? groupPanes().at(-1)!;
};

it("cycles through the tabs of a group", async () => {
  await mount();
  act(() => openPanel("artifacts"));
  const first = rightPane();
  const titles = [shownRight()];
  let pane = first;
  for (let i = 0; i < 4; i++) {
    act(() => void (pane = cycleTab(pane, 1)!));
    expect(groupPanes()).toContain(pane);
    titles.push(shownRight());
  }
  expect(titles).toEqual(["Artifacts", "Changes", "PR", "Files", "Artifacts"]);
  expect(pane).toBe(first);
  act(() => void (pane = cycleTab(pane, -1)!));
  expect(shownRight()).toBe("Files");
  expect(cycleTab(document.createElement("div"), 1)).toBeNull();
});

it("moves on when L is pressed twice, and puts the focus in the tab shown", async () => {
  cleanup();
  const Keys = () => {
    useVimKeys();
    return null;
  };
  render(
    <ClientProvider client={mockClient(demoSeed)}>
      <Keys />
      <Strip />
      <Dock />
    </ClientProvider>,
  );
  await screen.findAllByText("Artifacts");
  act(() => openPanel("artifacts"));
  const pane = rightPane();
  pane.tabIndex = -1;
  pane.focus();
  const press = () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "L", shiftKey: true, bubbles: true, cancelable: true }));
  await waitFor(() => {
    act(() => void press());
    expect(shownRight()).toBe("Changes");
  });
  act(() => void press());
  expect(shownRight()).toBe("PR");
  await waitFor(() => expect(rightPane().contains(document.activeElement)).toBe(true));
});
