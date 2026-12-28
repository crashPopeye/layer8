import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Puzzle } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";
import { openPanel } from "@/dock/Dock";
import { registerPanel } from "@/dock/registry";
import type { Client } from "@/lib/types";
import { getFocus, setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { tracked } from "@/lib/pending";
import { useVimKeys } from "@/lib/nav";
import { ClientProvider } from "@/lib/react";
import { drag } from "@/test-drag";
import { Labels } from "@/shell/Labels";
import { layout } from "@/test-layout";
import { registerBadge } from "./badges";
import { TasksPanel } from "./panel";

vi.mock("@/dock/Dock", async (actual) => ({ ...(await actual<typeof import("@/dock/Dock")>()), openPanel: vi.fn() }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  act(() => setFocus("app"));
});

function VimKeys() {
  useVimKeys();
  return null;
}

async function renderPanel(client: Client = mockClient(demoSeed)) {
  render(
    <ClientProvider client={tracked(client)}>
      <VimKeys />
      <TasksPanel />
    </ClientProvider>,
  );
  const [session] = (await client.getNode("task:eng-482/pr2-middleware", 1)).children.filter((c) => c.kind === "session");
  return session;
}

it("opens a session from its row in one click", async () => {
  const session = await renderPanel();
  fireEvent.click(await screen.findByText("Implement"));
  expect(getFocus()).toBe(session.addr);
});

it("moves over the rows with j and opens one with ⏎, once", async () => {
  await renderPanel();
  await screen.findByText("Implement");
  const rows = [...document.querySelectorAll<HTMLElement>("[role=tree] [data-nav-item]")];
  fireEvent.click(rows[0]);
  rows[0].focus();
  const before = getFocus();
  await waitFor(() => expect(rows[0].getAttribute("aria-selected")).toBe("true"));

  fireEvent.keyDown(rows[0], { key: "j" });
  expect(document.activeElement).toBe(rows[1]);
  expect(getFocus()).toBe(before);

  let clicks = 0;
  rows[1].addEventListener("click", () => clicks++);
  fireEvent.keyDown(rows[1], { key: "Enter" });
  await waitFor(() => expect(rows[1].getAttribute("aria-selected")).toBe("true"));
  expect(getFocus()).not.toBe(before);
  fireEvent.keyDown(rows[1], { key: "Enter" });
  expect(clicks).toBe(1);
});

it("hides a collapsed task's sessions and remembers the choice", async () => {
  await renderPanel();
  await screen.findByText("Implement");
  const row = screen.getByText("pr2-middleware").closest("[role=treeitem]")!;
  fireEvent.click(row.querySelector("[aria-label=Collapse]")!);
  expect(screen.queryByText("Implement")).toBeNull();
  expect(JSON.parse(localStorage.getItem("layer8:collapsed")!)).toEqual({ "task:eng-482/pr2-middleware": true });
});

it("shows registered badges on the rows of their kind, a throwing one as ⚠ without breaking the tree", async () => {
  const offs = [
    registerBadge({ id: "t:hello", title: "Hello", on: "task", component: ({ addr }) => (addr === "task:eng-482/pr2-middleware" ? <i>hi</i> : null) }),
    registerBadge({
      id: "t:boom",
      title: "Boom",
      on: "session",
      component: () => {
        throw new Error("boom");
      },
    }),
  ];
  await renderPanel();
  expect(await screen.findByText("hi")).toBeTruthy();
  expect((await screen.findAllByTitle("Boom: boom")).length).toBeGreaterThan(0);
  expect(screen.getByText("Implement")).toBeTruthy();
  offs.forEach((off) => off());
});

it("renames a task inline from its right-click menu, starting from the current title", async () => {
  await renderPanel();
  fireEvent.contextMenu(await screen.findByText("pr2-middleware"));
  fireEvent.click(await screen.findByRole("menuitem", { name: "rename" }));
  const input = (await screen.findByLabelText("Task title")) as HTMLInputElement;
  expect(input.value).toBe("pr2-middleware");
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.change(input, { target: { value: "middleware" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByText("middleware")).toBeTruthy();
});

it("shows each task's status on its row, muted once the user's list drops it", async () => {
  const client = mockClient([
    ...demoSeed,
    { target: "task:eng-482/pr3-docs", action: "set-stage", args: { stage: "In review" } },
    { target: "task:eng-501", action: "set-stage", args: { stage: "" } },
  ]);
  await renderPanel(client);
  const chip = (title: string) => screen.getByText(title).closest("[role=treeitem]")!.querySelector("span.rounded.border");
  await screen.findByText("pr3-docs");
  expect(chip("pr3-docs")?.textContent).toBe("In review");
  expect(chip("ENG-501 Upload progress UI")).toBeNull();

  await act(() => client.doOps([{ target: "ui:settings", action: "set-stages", args: { stages: ["Todo", "Done"] } }]));
  await waitFor(() => expect(chip("pr3-docs")?.getAttribute("title")).toBe("not in list"));
  expect(chip("pr2-middleware")?.getAttribute("title")).toBeNull();
});

it("sets a task's status from the Status submenu of its right-click menu", async () => {
  const client = mockClient(demoSeed);
  await renderPanel(client);
  fireEvent.contextMenu(await screen.findByText("pr3-docs"));
  const status = await screen.findByRole("menuitem", { name: "Status" });
  fireEvent.keyDown(status, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
  await waitFor(async () => expect((await client.getNode("task:eng-482", 1)).children.find((c) => c.title === "pr3-docs")?.stage).toBe("Done"));
});

it("keeps the menu above the scrolling tree and the focused card below it", async () => {
  await renderPanel();
  const menu = screen.getByRole("navigation", { name: "Menu" });
  expect([...menu.querySelectorAll("button > span")].map((b) => b.textContent)).toEqual(["Projects", "Search", "Workflows", "New task"]);
  fireEvent.click(screen.getByText("Workflows"));
  expect(openPanel).toHaveBeenCalledWith("workflows");

  act(() => setFocus("task:eng-482/pr2-middleware"));
  const card = (await screen.findByTitle("New session (⌘T)")).closest(".border-t")!;
  const tree = screen.getByRole("tree");
  expect(tree.contains(card)).toBe(false);
  expect(tree.parentElement!.lastElementChild).toBe(card);
});

it("lists the pinned panels under the fixed entries, skipping unknown ones, and unpins one by right-click", async () => {
  const off = registerPanel({ id: "pr", title: "PR", icon: Puzzle, component: () => null, defaultPosition: "right" });
  await renderPanel(mockClient(demoSeed, { pinnedPanels: ["gone", "workflows", "pr"] }));
  const menu = screen.getByRole("navigation", { name: "Menu" });
  const labels = () => [...menu.querySelectorAll("button > span")].map((b) => b.textContent);
  const entry = await within(menu).findByRole("button", { name: "PR" });
  expect(labels()).toEqual(["Projects", "Search", "Workflows", "New task", "PR"]);
  fireEvent.click(entry);
  expect(openPanel).toHaveBeenCalledWith("pr");

  fireEvent.contextMenu(entry);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Unpin from sidebar" }));
  await waitFor(() => expect(labels()).toEqual(["Projects", "Search", "Workflows", "New task"]));
  off();
});

it("shows a spinner in place of a row's dot while an action runs on it", async () => {
  const client = mockClient(demoSeed);
  const real = client.doOps;
  let finish!: () => void;
  vi.spyOn(client, "doOps").mockImplementationOnce((ops) => new Promise((res) => (finish = () => res(real(ops)))));
  await renderPanel(client);
  const row = (await screen.findByText("pr3-docs")).closest("[role=treeitem]")!;
  fireEvent.contextMenu(row);
  const status = await screen.findByRole("menuitem", { name: "Status" });
  fireEvent.keyDown(status, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
  await waitFor(() => expect(row.querySelector("[role=status]")).toBeTruthy());
  await act(async () => finish());
  await waitFor(() => expect(row.querySelector("[role=status]")).toBeNull());
});

it("shows Loading, not the empty state, until the tree is read", async () => {
  const client = mockClient(demoSeed);
  render(
    <ClientProvider client={{ ...client, getNode: () => new Promise(() => {}) }}>
      <TasksPanel />
    </ClientProvider>,
  );
  expect(screen.getByText("Loading…")).toBeTruthy();
  expect(screen.queryByText(/No projects yet/)).toBeNull();
});

it("shows a task's whole menu at once, even while the daemon does not answer", async () => {
  const client = mockClient(demoSeed);
  const getNode: Client["getNode"] = (addr, depth) => (addr.startsWith("task:") ? new Promise(() => {}) : client.getNode(addr, depth));
  render(
    <ClientProvider client={{ ...client, getNode }}>
      <TasksPanel />
    </ClientProvider>,
  );
  fireEvent.contextMenu(await screen.findByText("pr2-middleware"));
  expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Open", "done", "archive", "rename", "Status", "remove"]);
});

const dragRow = (from: string, to: string, clientY: number) => {
  const row = (title: string) => screen.getByText(title).closest("[role=treeitem]")!;
  drag(row(from), row(to), clientY);
};

const titles = () => [...document.querySelectorAll("[role=tree] [role=treeitem]")].map((r) => r.querySelector(".truncate")?.textContent);

it("reorders sub-tasks, tasks and projects by dragging a row onto a sibling", async () => {
  const client = mockClient(demoSeed);
  await renderPanel(client);
  await screen.findByText("pr3-docs");

  dragRow("pr3-docs", "pr1-store", -1);
  await waitFor(() => expect(titles().indexOf("pr3-docs")).toBeLessThan(titles().indexOf("pr1-store")));

  dragRow("ENG-470 Retry webhooks", "ENG-482 Rate-limit uploads", 1);
  await waitFor(() => expect(titles().indexOf("ENG-470 Retry webhooks")).toBeGreaterThan(titles().indexOf("ENG-482 Rate-limit uploads")));

  dragRow("web-app", "api-gateway", -1);
  await waitFor(() => expect(titles().indexOf("web-app")).toBeLessThan(titles().indexOf("api-gateway")));
});

it("does not drop a row outside its siblings", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  await renderPanel(client);
  await screen.findByText("pr3-docs");
  dragRow("pr3-docs", "ENG-470 Retry webhooks", -1);
  dragRow("ENG-470 Retry webhooks", "web-app", -1);
  expect(doOps).not.toHaveBeenCalledWith([expect.objectContaining({ action: "move" })]);
});

it("shows the shortcut icons of every row while labels show", async () => {
  const restore = layout((el) => (el.matches("[data-nav-item]") ? [0, 0, 100, 20] : null));
  const client = mockClient(demoSeed, { labelMode: true, shortcuts: [{ label: "Spec", on: "task", url: "https://example.com/spec" }] });
  render(
    <ClientProvider client={client}>
      <Labels />
    </ClientProvider>,
  );
  await renderPanel(client);
  await screen.findByText("Implement");
  expect(screen.queryByTitle("Spec")).toBeNull();
  fireEvent.keyDown(document.body, { key: ";", metaKey: true });
  expect((await screen.findAllByTitle("Spec")).length).toBeGreaterThan(1);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByTitle("Spec")).toBeNull();
  restore();
});

it("shows the dragged title and where it would land, and cancels with Escape", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  await renderPanel(client);
  const row = (title: string) => screen.getByText(title).closest("[role=treeitem]")!;
  await screen.findByText("pr3-docs");
  const target = row("pr1-store");
  document.elementFromPoint = () => target;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: -10, width: 100, height: 20 }));

  fireEvent.pointerDown(row("pr3-docs"), { button: 0, clientX: 0, clientY: 100, pointerId: 1 });
  fireEvent.pointerMove(document, { clientX: 10, clientY: -1, pointerId: 1 });
  expect(target.querySelector("span.bg-primary")).not.toBeNull();
  expect(screen.getAllByText("pr3-docs")).toHaveLength(2);

  fireEvent.keyDown(document, { key: "Escape" });
  expect(target.querySelector("span.bg-primary")).toBeNull();
  fireEvent.pointerUp(document, { clientX: 10, clientY: -1, pointerId: 1 });
  expect(doOps).not.toHaveBeenCalledWith([expect.objectContaining({ action: "move" })]);
  vi.restoreAllMocks();
});
