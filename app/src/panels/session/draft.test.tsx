import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openSession } from "@/dock/Dock";
import { arm, getArmed } from "@/lib/armed";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { UiSettings } from "@/lib/keymap";
import type { Addr } from "@/lib/types";
import { DraftTask, workflowName } from "./draft";

vi.mock("@/dock/Dock", () => ({ openSession: vi.fn(), newDraft: vi.fn(), closeTab: vi.fn() }));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
  act(() => ["project:api", "project:quick-fix", "project:Quick Fix"].forEach((p) => arm(p, null)));
  vi.clearAllMocks();
});

function setup() {
  const client = mockClient([{ target: "app", action: "add-project", args: { path: "/src/api" } }]);
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <DraftTask project="project:api" />
    </ClientProvider>,
  );
  const send = (text: string) => {
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: text } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter" });
  };
  return { client, doOps, send };
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("shows labelled chips, keeps title and slug behind Options and focuses the composer", async () => {
  setup();
  expect(await screen.findByRole("button", { name: /from\s*main/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Workflow:\s*none/ })).toBeTruthy();
  expect(screen.queryByLabelText("Title")).toBeNull();
  expect(screen.queryByLabelText("Slug")).toBeNull();
  expect(document.activeElement).toBe(screen.getByLabelText("Message"));
});

it("creates the task from the first message, starts its session and replaces the draft tab", async () => {
  const { doOps, send } = setup();
  expect(doOps).not.toHaveBeenCalled();

  send("Reproduce the 0-byte upload crash\nwith a test");

  await waitFor(() => expect(doOps).toHaveBeenCalledTimes(2));
  const [[[create]], [[start]]] = doOps.mock.calls;
  expect(create).toEqual({ target: "project:api", action: "create-task", args: { prompt: "Reproduce the 0-byte upload crash\nwith a test" } });
  expect(start.target).toMatch(/^task:reproduce-the-0-byte-upload-crash-[a-z0-9]{4}$/);
  expect(start).toMatchObject({ action: "start-session", args: { prompt: "Reproduce the 0-byte upload crash\nwith a test" } });
  await waitFor(() => expect(openSession).toHaveBeenCalledWith(expect.stringMatching(/^session:/), start.target, "draft:project:api"));
});

it("runs the picked workflow on the new task with the first message as its prompt", async () => {
  const { doOps, send } = setup();
  fireEvent.keyDown(await screen.findByRole("button", { name: /Workflow:/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^quick-fix/ }));
  fireEvent.click(await screen.findByRole("switch", { name: "Autopilot" }));
  expect(getArmed("project:api")).toEqual({ workflow: "quick-fix", autopilot: true });
  expect(doOps).not.toHaveBeenCalled();

  send("Fix the upload crash");

  await waitFor(() => expect(doOps).toHaveBeenCalledTimes(2));
  const [[[create]], [[run]]] = doOps.mock.calls;
  expect(create.action).toBe("create-task");
  expect(run).toMatchObject({ action: "run-workflow", args: { workflow: "quick-fix", autopilot: true, prompt: "Fix the upload crash" } });
  expect(run.target).toMatch(/^task:/);
  await waitFor(() => expect(openSession).toHaveBeenCalledWith(expect.stringMatching(/^session:/), run.target, "draft:project:api"));
  expect(getArmed("project:api")).toBeUndefined();
});

it("passes the filled fields through", async () => {
  const { doOps, send } = setup();
  fireEvent.click(await screen.findByRole("button", { name: /Options/ }));
  type("Title", "Upload crash");
  type("Slug", "eng-9");
  fireEvent.click(screen.getByRole("button", { name: /^from/ }));
  type("Base branch", "develop");

  send("Fix it");

  await waitFor(() => expect(doOps).toHaveBeenCalledTimes(2));
  expect(doOps.mock.calls[0][0][0].args).toEqual({ title: "Upload crash", prompt: "Fix it", slug: "eng-9", base: "develop" });
  expect(doOps.mock.calls[1][0][0].target).toBe("task:eng-9");
});

it("shows a create-task error in place and keeps the text", async () => {
  const { client, send } = setup();
  await client.doOps([{ target: "project:api", action: "create-task", args: { title: "x", slug: "taken" } }]);
  fireEvent.click(await screen.findByRole("button", { name: /Options/ }));
  type("Slug", "taken");

  send("Do the thing");

  expect(await screen.findByText("task task:taken already exists")).toBeTruthy();
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Do the thing");
  expect(openSession).not.toHaveBeenCalled();
});

function draftIn(project: { path: string; name?: string }, ui: UiSettings = {}) {
  const client = mockClient([{ target: "app", action: "add-project", args: project }], ui);
  const addr: Addr = `project:${project.name ?? project.path.split("/").pop()}`;
  render(
    <ClientProvider client={client}>
      <DraftTask project={addr} />
    </ClientProvider>,
  );
  return addr;
}

it("pre-arms the project's own workflow with the autopilot default", async () => {
  const project = draftIn({ path: "/src/quick-fix" }, { defaults: { autopilot: "true" } });
  expect(await screen.findByRole("button", { name: /Workflow:\s*quick-fix/ })).toBeTruthy();
  expect(getArmed(project)).toEqual({ workflow: "quick-fix", autopilot: true });
});

it("matches the workflow of a project named in mixed case", async () => {
  expect(workflowName("Billing API")).toBe("billing-api");
  const project = draftIn({ path: "/src/qf", name: "Quick Fix" });
  await waitFor(() => expect(getArmed(project)).toEqual({ workflow: "quick-fix", autopilot: false }));
});

it("arms nothing when the project has no workflow of its own", async () => {
  draftIn({ path: "/src/api" }, { defaults: { autopilot: "true" } });
  expect(await screen.findByRole("button", { name: /Workflow:\s*none/ })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 10));
  expect(getArmed("project:api")).toBeUndefined();
});

it("does not re-arm once the user picks no workflow", async () => {
  const project = draftIn({ path: "/src/quick-fix" });
  fireEvent.keyDown(await screen.findByRole("button", { name: /Workflow:\s*quick-fix/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^None/ }));
  expect(await screen.findByRole("button", { name: /Workflow:\s*none/ })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 10));
  expect(getArmed(project)).toBeUndefined();
});
