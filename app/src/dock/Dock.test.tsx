import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Puzzle } from "lucide-react";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ClientProvider } from "@/lib/react";
import { demoSeed, mockClient } from "@/lib/mock";
import "@/panels";
import { closeActive, Dock, openPanel } from "./Dock";
import { registerPanel } from "./registry";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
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
