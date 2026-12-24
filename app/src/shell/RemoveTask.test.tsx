import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { closeTabsOf } from "@/dock/Dock";
import { getFocus, setFocus } from "@/lib/focus";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { runAction } from "@/lib/run-action";
import { RemoveTaskDialog } from "./RemoveTask";

vi.mock("@/dock/Dock", () => ({ closeTabsOf: vi.fn(), newDraft: vi.fn(), show: vi.fn(), openPanel: vi.fn(), flushLayout: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  act(() => setFocus("app"));
});

/** Asks to remove target, with changed files per task address; a task left out cannot be read. */
async function ask(target: string, changed: Record<string, number>) {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Rate limit", slug: "eng-482" } },
    { target: "task:eng-482", action: "create-subtask", args: { name: "store" } },
    { target: "task:eng-482", action: "create-subtask", args: { name: "docs" } },
  ]);
  client.getJSON = async <T,>(path: string) => {
    const task = new URL(path, "http://x").searchParams.get("task")!;
    if (!(task in changed)) throw new Error("no worktree");
    return { files: Array(changed[task]).fill({}) } as T;
  };
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <RemoveTaskDialog />
    </ClientProvider>,
  );
  await act(() => runAction(client, target, { name: "remove" }));
  await screen.findByRole("button", { name: "Remove" });
  return { client, doOps, text: () => screen.getByRole("dialog").textContent };
}

it("names the task, its sub-tasks, what stays and what would be lost, then removes it", async () => {
  const { client, doOps, text } = await ask("task:eng-482", { "task:eng-482": 0, "task:eng-482/store": 3 });
  expect(text()).toContain("Remove “Rate limit”?");
  expect(text()).toContain("its 2 sub-tasks");
  expect(text()).toContain("branches and the artifacts folder stay on disk");
  expect(text()).toContain("Uncommitted changes will be lost: store (3 files).");
  expect(text()).toContain("Could not check for uncommitted changes: docs.");
  expect(doOps).not.toHaveBeenCalled();

  act(() => setFocus("task:eng-482/store"));
  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  await waitFor(() => expect(closeTabsOf).toHaveBeenCalledWith(["task:eng-482", "task:eng-482/store", "task:eng-482/docs"]));
  expect(getFocus()).toBe("app");
  await expect(client.getNode("task:eng-482")).rejects.toThrow("not found");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("does nothing when cancelled, and warns of nothing when all is committed", async () => {
  const { doOps, text } = await ask("task:eng-482/docs", { "task:eng-482/docs": 0 });
  expect(text()).not.toContain("sub-task");
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(doOps).not.toHaveBeenCalled();
});
