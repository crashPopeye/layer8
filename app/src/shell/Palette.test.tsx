import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { getFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { openAction, Palette, setPaletteOpen } from "./Palette";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

afterEach(() => act(() => setPaletteOpen(false)));

const mount = () => {
  const client = mockClient(demoSeed);
  render(
    <ClientProvider client={client}>
      <Palette />
    </ClientProvider>,
  );
  return client;
};

it("asks for an action's args inside the palette and closes once it ran", async () => {
  const client = mount();
  act(() => openAction("task:eng-482", "rename"));

  expect(await screen.findByText("Task · ENG-482 Rate-limit uploads")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Rate limits" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect((await client.getNode("task:eng-482", 0)).title).toBe("Rate limits");
});

it("offers a single choice arg as rows to pick", async () => {
  mount();
  act(() => openAction("task:eng-482", "open"));
  expect(await screen.findByRole("option", { name: "editor" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "finder" })).toBeTruthy();
});

it("titles set-stage Set status and offers clearing it as None", async () => {
  const client = mount();
  act(() => openAction("task:eng-482", "set-stage"));
  expect((await screen.findAllByText("Set status")).length).toBeGreaterThan(0);
  fireEvent.click(await screen.findByRole("option", { name: "None" }));
  await waitFor(async () => expect((await client.getNode("project:api-gateway", 1)).children.find((c) => c.addr === "task:eng-482")?.stage).toBeUndefined());
});

it("opens the draft of the picked project", async () => {
  mount();
  act(() => setPaletteOpen(true));
  fireEvent.click(await screen.findByRole("option", { name: "New task in api-gateway" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(getFocus()).toBe("project:api-gateway");
});
