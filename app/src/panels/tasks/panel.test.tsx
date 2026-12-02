import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { getFocus, setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { registerBadge } from "./badges";
import { TasksPanel } from "./panel";

afterEach(() => {
  cleanup();
  localStorage.clear();
  act(() => setFocus("app"));
});

async function renderPanel() {
  const client = mockClient(demoSeed);
  render(
    <ClientProvider client={client}>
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
