import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openSession } from "@/dock/Dock";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { DraftTask } from "./draft";

vi.mock("@/dock/Dock", () => ({ openSession: vi.fn(), newDraft: vi.fn(), closeTab: vi.fn() }));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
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

it("creates the task from the first message, starts its session and replaces the draft tab", async () => {
  const { doOps, send } = setup();
  expect(doOps).not.toHaveBeenCalled();

  send("Reproduce the 0-byte upload crash\nwith a test");

  await waitFor(() => expect(doOps).toHaveBeenCalledTimes(2));
  const [[[create]], [[start]]] = doOps.mock.calls;
  expect(create).toEqual({ target: "project:api", action: "create-task", args: { title: "Reproduce the 0-byte upload crash" } });
  expect(start.target).toMatch(/^task:reproduce-the-0-[a-z0-9]{4}$/);
  expect(start).toMatchObject({ action: "start-session", args: { prompt: "Reproduce the 0-byte upload crash\nwith a test" } });
  await waitFor(() => expect(openSession).toHaveBeenCalledWith(expect.stringMatching(/^session:/), start.target, "draft:project:api"));
});

it("passes the filled fields through", async () => {
  const { doOps, send } = setup();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Upload crash" } });
  fireEvent.change(screen.getByLabelText("Slug"), { target: { value: "eng-9" } });
  fireEvent.change(screen.getByLabelText("Base branch"), { target: { value: "develop" } });

  send("Fix it");

  await waitFor(() => expect(doOps).toHaveBeenCalledTimes(2));
  expect(doOps.mock.calls[0][0][0].args).toEqual({ title: "Upload crash", slug: "eng-9", base: "develop" });
  expect(doOps.mock.calls[1][0][0].target).toBe("task:eng-9");
});

it("shows a create-task error in place and keeps the text", async () => {
  const { client, send } = setup();
  await client.doOps([{ target: "project:api", action: "create-task", args: { title: "x", slug: "taken" } }]);
  fireEvent.change(screen.getByLabelText("Slug"), { target: { value: "taken" } });

  send("Do the thing");

  expect(await screen.findByText("task task:taken already exists")).toBeTruthy();
  expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Do the thing");
  expect(openSession).not.toHaveBeenCalled();
});
