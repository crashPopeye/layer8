import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newSession, openPanel, openSession } from "@/dock/Dock";
import { newTask } from "@/lib/commands";
import type { UiSettings } from "@/lib/keymap";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Op } from "@/lib/types";
import { setSettingsOpen } from "@/shell/Settings";
import { FirstRun, Welcome } from "./welcome";

vi.mock("@/dock/Dock", () => ({ openSession: vi.fn(), openPanel: vi.fn(), newSession: vi.fn() }));
vi.mock("@/lib/commands", () => ({ newTask: vi.fn() }));
vi.mock("@/lib/tauri", async (actual) => ({ ...(await actual<object>()), openUrl: vi.fn() }));
vi.mock("@/shell/Settings", () => ({ setSettingsOpen: vi.fn() }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.clearAllMocks();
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
  expect(screen.getByText("Tailor layer8").closest("button")!.disabled).toBe(false);
});

it("starts the setup interview in a new task of the project", async () => {
  const doOps = renderFirstRun();
  vi.spyOn(window, "prompt").mockReturnValue("/code/api");
  fireEvent.click(await screen.findByText("Add project"));
  await screen.findByText("api is ready.");
  fireEvent.click(screen.getByText("Tailor layer8"));
  await waitFor(() => expect(doOps.mock.calls.map(([[op]]) => op.action)).toEqual(["add-project", "create-task", "start-session"]));
  const args = doOps.mock.calls[2][0][0].args as { skill: string; prompt: string };
  expect(args.skill).toBe("layer8:setup");
  expect(args.prompt).not.toBe("");
  await waitFor(() => expect(openSession).toHaveBeenCalled());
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

function renderWelcome(seed: Op[] = [], ui: UiSettings = {}) {
  const client = mockClient(seed, ui);
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Welcome />
    </ClientProvider>,
  );
  return doOps;
}

const card = (title: string) => screen.getByRole("heading", { name: title }).closest("li")!;
const tryIt = (title: string, label: string) => fireEvent.click(within(card(title)).getByRole("button", { name: label }));

it("shows the six concepts, each trying its command", async () => {
  const doOps = renderWelcome([{ target: "app", action: "add-project", args: { path: "/code/api" } }]);
  await screen.findByText("api is ready.");
  for (const title of ["Tasks and sub-tasks", "Sessions", "Skills", "Workflows", "Task statuses", "Custom panels"]) {
    expect(within(card(title)).getByRole("button", { name: "Learn more" })).toBeTruthy();
  }
  expect(screen.getByText(/sub-tasks stack PRs on it/)).toBeTruthy();

  tryIt("Tasks and sub-tasks", "New task");
  expect(newTask).toHaveBeenCalledTimes(1);
  tryIt("Sessions", "New session");
  expect(newSession).not.toHaveBeenCalled();
  expect(newTask).toHaveBeenCalledTimes(2);
  tryIt("Skills", "See the skills");
  expect(openUrl).toHaveBeenCalledWith("https://crashpopeye.github.io/layer8/docs/guides/workflows/#skills");
  tryIt("Workflows", "Open workflows");
  expect(openPanel).toHaveBeenCalledWith("workflows");
  tryIt("Task statuses", "Edit statuses");
  expect(setSettingsOpen).toHaveBeenCalledWith(true, "Task statuses");
  tryIt("Custom panels", "Build a panel");
  await waitFor(() => expect(doOps.mock.calls.map(([[op]]) => op.action)).toEqual(["create-task", "start-session"]));
  expect(doOps.mock.calls[1][0][0].args).toMatchObject({ skill: "layer8:make-panel" });
});

it("asks for a project before building a panel", async () => {
  const doOps = renderWelcome();
  await screen.findByText("Add project");
  tryIt("Custom panels", "Build a panel");
  expect(await screen.findByText("Add a project first")).toBeTruthy();
  expect(doOps).not.toHaveBeenCalled();
});

it("shows the user's own key on a concept", async () => {
  renderWelcome([], { keys: { "new-task": "⌘⇧K" } });
  await waitFor(() => expect(within(card("Tasks and sub-tasks")).getByText("⌘⇧K")).toBeTruthy());
  expect(within(card("Tasks and sub-tasks")).getByText("⌘⇧N")).toBeTruthy();
});
