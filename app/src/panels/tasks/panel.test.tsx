import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { getFocus, setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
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
