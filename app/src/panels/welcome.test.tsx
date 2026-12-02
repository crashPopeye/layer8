import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Op } from "@/lib/types";
import { FirstRun } from "./welcome";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

function renderFirstRun(seed: Op[] = []) {
  const client = mockClient(seed);
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <FirstRun>
        <p>hint</p>
      </FirstRun>
    </ClientProvider>,
  );
  return doOps;
}

it("welcomes a fresh install and adds the first project, staying open for the next step", async () => {
  vi.spyOn(window, "prompt").mockReturnValue("/code/api");
  const doOps = renderFirstRun();
  fireEvent.click(await screen.findByText("Add project"));
  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: "app", action: "add-project", args: { path: "/code/api" } }]));
  expect(await screen.findByText("api is ready.")).toBeTruthy();
  expect(screen.getByText("Set up layer8").closest("button")!.disabled).toBe(false);
});

it("starts the setup session in a new task of the project", async () => {
  const doOps = renderFirstRun();
  vi.spyOn(window, "prompt").mockReturnValue("/code/api");
  fireEvent.click(await screen.findByText("Add project"));
  await screen.findByText("api is ready.");
  fireEvent.click(screen.getByText("Set up layer8"));
  await waitFor(() => expect(doOps.mock.calls.map(([[op]]) => op.action)).toEqual(["add-project", "create-task", "start-session"]));
  expect(doOps.mock.calls[2][0][0].args).toMatchObject({ skill: "layer8:setup" });
});

it("shows the hint once a project exists", async () => {
  renderFirstRun([{ target: "app", action: "add-project", args: { path: "/code/api" } }]);
  await new Promise((r) => setTimeout(r, 10));
  expect(screen.getByText("hint")).toBeTruthy();
  expect(screen.queryByText("Welcome to layer8")).toBeNull();
});

it("shows the hint after the welcome is dismissed", async () => {
  renderFirstRun();
  fireEvent.click(await screen.findByText("Don't show again"));
  expect(screen.getByText("hint")).toBeTruthy();
  expect(localStorage.getItem("layer8:welcome-dismissed")).toBe("1");
});
