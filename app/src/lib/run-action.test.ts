import { afterEach, expect, it, vi } from "vitest";
import { openAction } from "@/components/action-form";
import { newDraft } from "@/dock/Dock";
import { toast } from "@/shell/Toasts";
import { mockClient } from "./mock";
import { runAction } from "./run-action";

vi.mock("@/components/action-form", () => ({ openAction: vi.fn() }));
vi.mock("@/dock/Dock", () => ({ newDraft: vi.fn() }));
vi.mock("@/shell/Toasts", () => ({ toast: vi.fn() }));

afterEach(() => vi.clearAllMocks());

const seeded = () =>
  mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Rate limit", slug: "eng-482" } },
    { target: "task:eng-482", action: "create-subtask", args: { name: "api" } },
    { target: "task:eng-482/api", action: "done" },
  ]);

it("runs an action without args at once and opens the form of one with args", async () => {
  const client = seeded();
  const doOps = vi.spyOn(client, "doOps");

  await runAction(client, "task:eng-482", { name: "done" });
  expect(doOps).toHaveBeenCalledWith([{ target: "task:eng-482", action: "done" }]);
  expect(openAction).not.toHaveBeenCalled();

  await runAction(client, "task:eng-482", { name: "open", args: { type: "object" } });
  expect(openAction).toHaveBeenCalledWith("task:eng-482", "open");

  await runAction(client, "project:api", { name: "create-task", args: { type: "object" } });
  expect(newDraft).toHaveBeenCalledWith("project:api");
});

it("archives at once and undoes it parent first, restoring each task's status", async () => {
  const client = seeded();
  await runAction(client, "task:eng-482", { name: "archive" });
  const [, text, action] = vi.mocked(toast).mock.calls[0];
  expect(text).toBe("Archived 2 tasks");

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
