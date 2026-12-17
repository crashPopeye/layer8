import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openTaskFolder } from "@/lib/commands";
import { setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { ArtifactList } from "./artifacts";

afterEach(() => {
  cleanup();
  act(() => setFocus("app"));
});

it("reveals an artifact in Finder from its right-click menu", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  setFocus("task:eng-482");
  render(
    <ClientProvider client={client}>
      <ArtifactList />
    </ClientProvider>,
  );
  fireEvent.contextMenu(await screen.findByText("05-plan.md"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Reveal in Finder" }));
  expect(doOps).toHaveBeenCalledWith([{ target: "artifact:eng-482/05-plan.md", action: "reveal" }]);
});

it("opens the task folder in the terminal while one of its artifacts is focused", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  setFocus("artifact:eng-482/05-plan.md");
  await openTaskFolder(client);
  expect(doOps).toHaveBeenCalledWith([{ target: "task:eng-482", action: "open-folder", args: { target: "terminal" } }]);
});
