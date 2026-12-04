import { afterEach, expect, it, vi } from "vitest";
import { closeTabsOf, newDraft, show } from "@/dock/Dock";
import { openAction } from "@/shell/Palette";
import { toast } from "@/shell/Toasts";
import { act, renderHook } from "@testing-library/react";
import { mockClient } from "./mock";
import { tracked, usePending } from "./pending";
import { runAction } from "./run-action";

vi.mock("@/shell/Palette", () => ({ openAction: vi.fn() }));
vi.mock("@/dock/Dock", () => ({ closeTabsOf: vi.fn(), newDraft: vi.fn(), show: vi.fn() }));
vi.mock("@/shell/Toasts", () => ({ toast: vi.fn() }));

afterEach(() => vi.clearAllMocks());

const seeded = () =>
  mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Rate limit", slug: "eng-482" } },
    { target: "task:eng-482", action: "create-subtask", args: { name: "api" } },
    { target: "task:eng-482/api", action: "done" },
  ]);

it("runs an action at once unless it needs input, which it asks for in the palette", async () => {
  const client = seeded();
  const doOps = vi.spyOn(client, "doOps");

  await runAction(client, "task:eng-482", { name: "start-session", args: { type: "object", properties: { prompt: { type: "string" } } } });
  expect(doOps).toHaveBeenLastCalledWith([{ target: "task:eng-482", action: "start-session" }]);
  expect(show).toHaveBeenCalledWith(expect.stringMatching(/^session:/));

  await runAction(client, "task:eng-482", { name: "done" });
  expect(doOps).toHaveBeenCalledWith([{ target: "task:eng-482", action: "done" }]);
  expect(openAction).not.toHaveBeenCalled();

  await runAction(client, "task:eng-482", { name: "open", args: { type: "object", required: ["target"], properties: { target: { enum: ["editor"] } } } });
  expect(openAction).toHaveBeenCalledWith("task:eng-482", "open");

  await runAction(client, "task:eng-482", { name: "set-link", args: { type: "object", properties: { url: { type: "string" } } } });
  expect(openAction).toHaveBeenLastCalledWith("task:eng-482", "set-link");


  await runAction(client, "project:api", { name: "create-task", args: { type: "object" } });
  expect(newDraft).toHaveBeenCalledWith("project:api");
});

it("archives at once and undoes it parent first, restoring each task's status", async () => {
  const client = seeded();
  await runAction(client, "task:eng-482", { name: "archive" });
  const [, text, action] = vi.mocked(toast).mock.calls[0];
  expect(text).toBe("Archived 2 tasks");
  expect(closeTabsOf).toHaveBeenCalledWith(["task:eng-482", "task:eng-482/api"]);

  const doOps = vi.spyOn(client, "doOps");
  action!.run();
  await vi.waitFor(() =>
    expect(doOps.mock.calls.map(([[op]]) => [op.target, op.action])).toEqual([
      ["task:eng-482", "reopen"],
      ["task:eng-482/api", "reopen"],
      ["task:eng-482/api", "done"],
    ]),
  );
  expect((await client.getNode("task:eng-482", 0)).fields?.status).toBe("active");
  expect((await client.getNode("task:eng-482/api", 0)).fields?.status).toBe("done");
});

it("shows the archive as pending on the task and its sub-task until it is done", async () => {
  const client = tracked(seeded());
  const { result } = renderHook(() => [usePending("task:eng-482"), usePending("task:eng-482/api")]);
  let done!: Promise<unknown>;
  act(() => void (done = runAction(client, "task:eng-482", { name: "archive" })));
  expect(result.current).toEqual(["archive", "archive"]);
  await act(() => done);
  expect(result.current).toEqual([null, null]);
});
