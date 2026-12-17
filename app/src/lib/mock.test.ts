import { expect, it } from "vitest";
import { mockClient } from "./mock";
import type { L8Event } from "./types";

it("adds a project, lists it under app and announces the change", async () => {
  const client = mockClient();
  const seen: L8Event[] = [];
  client.subscribe((e) => seen.push(e));

  const [r] = await client.doOps([{ target: "app", action: "add-project", args: { path: "/Users/alex/src/api-gateway/" } }]);

  expect(r).toEqual({ ok: true, addr: "project:api-gateway", message: "added project api-gateway" });
  expect((await client.getNode("app")).children.filter((c) => c.kind === "project")).toEqual([
    { addr: "project:api-gateway", kind: "project", title: "api-gateway" },
  ]);
  expect((await client.getNode("project:api-gateway")).fields).toEqual({ path: "/Users/alex/src/api-gateway", defaultBranch: "main" });
  expect(seen).toEqual([{ type: "node", data: { addrs: ["app", "project:api-gateway"] } }]);
});

it("rejects duplicates, unknown actions and unknown nodes", async () => {
  const client = mockClient();
  const add = { target: "app", action: "add-project", args: { path: "/src/api" } };
  const [, dup, unknown] = await client.doOps([add, add, { target: "app", action: "explode" }]);
  expect(dup).toEqual({ ok: false, addr: "app", message: 'project "api" already exists' });
  expect(unknown).toEqual({ ok: false, addr: "app", message: 'app has no action "explode"' });
  await expect(client.getNode("project:nope")).rejects.toThrow("not found: project:nope");
});

it("runs a workflow step by step, keeping each step's session", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Fix", slug: "fix" } },
  ]);
  const [started] = await client.doOps([{ target: "task:fix", action: "run-workflow", args: { workflow: "quick-fix", autopilot: true, prompt: "Go" } }]);
  expect(started.addr).toMatch(/^session:/);
  await client.doOps([{ target: "task:fix", action: "advance" }]);

  const wf = (await client.getNode("task:fix", 0)).fields!.workflow as any;
  expect(wf).toMatchObject({ name: "quick-fix", step: "describe-pr", status: "running" });
  expect(wf.steps.map((s: any) => s.progress["task:fix"].state)).toEqual(["done", "running"]);
  expect(`session:${wf.steps[0].progress["task:fix"].session}`).toBe(started.addr);
});

it("generates distinct slugs for tasks with the same title and reports what archive archived", async () => {
  const client = mockClient([{ target: "app", action: "add-project", args: { path: "/src/api" } }]);
  const create = { target: "project:api", action: "create-task", args: { title: "Fix the bug in uploads" } };
  const [a, b] = await client.doOps([create, create]);
  expect(a.addr).toMatch(/^task:fix-the-bug-in-uploads-[a-z0-9]{4}$/);
  expect(b.addr).toMatch(/^task:fix-the-bug-in-uploads-[a-z0-9]{4}$/);
  expect(a.addr).not.toBe(b.addr);

  await client.doOps([
    { target: a.addr, action: "create-subtask", args: { name: "pr1" } },
    { target: `${a.addr}/pr1`, action: "done" },
  ]);
  const [r] = await client.doOps([{ target: a.addr, action: "archive" }]);
  expect(r.data).toEqual({
    archived: [
      { addr: a.addr, status: "active" },
      { addr: `${a.addr}/pr1`, status: "done" },
    ],
  });
});
