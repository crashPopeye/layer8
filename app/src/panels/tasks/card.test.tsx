import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { arm, getArmed } from "@/lib/armed";
import { getFocus, setFocus } from "@/lib/focus";
import { mockClient } from "@/lib/mock";
import { tracked } from "@/lib/pending";
import { ClientProvider } from "@/lib/react";
import type { Op } from "@/lib/types";
import { TaskCard } from "./card";
import type { TreeItem } from "./tree";

const T = "task:fix";

async function show(seed: Op[] = [], children: TreeItem[] = [], item: Partial<TreeItem> = {}) {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Fix login", slug: "fix" } },
    ...seed,
  ]);
  const sessions = (await client.getNode(T, 1)).children.filter((c) => c.kind === "session");
  const doOps = vi.spyOn(client, "doOps");
  act(() => setFocus(T));
  render(
    <ClientProvider client={tracked(client)}>
      <TaskCard item={{ addr: T, kind: "task", title: "Fix login", status: "active", children, sessions, ...item }} />
    </ClientProvider>,
  );
  return { doOps, sessions };
}

afterEach(() => {
  cleanup();
  act(() => {
    arm(T, null);
    setFocus("app");
  });
});

it("arms the picked workflow without sending anything, and lists its steps", async () => {
  const { doOps } = await show();
  fireEvent.keyDown(await screen.findByRole("button", { name: "Run a workflow" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /^quick-fix/ }));

  expect(getArmed(T)).toEqual({ workflow: "quick-fix", autopilot: false });
  expect(await screen.findByText("Starts with your next message.")).toBeTruthy();
  expect(await screen.findByText("describe-pr")).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: "Autopilot" }));
  expect(getArmed(T)?.autopilot).toBe(true);
  expect(doOps).not.toHaveBeenCalled();
});

it("sends set-autopilot, next-step and stop-workflow from the run's row", async () => {
  const { doOps } = await show([
    { target: T, action: "run-workflow", args: { workflow: "feature" } },
    { target: T, action: "advance" },
  ]);
  const sent = () => doOps.mock.calls.map(([[op]]) => [op.action, op.args]);

  fireEvent.click(await screen.findByRole("switch", { name: "Autopilot" }));
  await waitFor(() => expect(sent()).toEqual([["set-autopilot", { autopilot: true }]]));
  fireEvent.click(screen.getByText("Next ▸"));
  await waitFor(() => expect(sent()).toContainEqual(["next-step", undefined]));
  fireEvent.click(await screen.findByTitle("Stop the workflow"));
  await waitFor(() => expect(sent()).toContainEqual(["stop-workflow", undefined]));
});

it("disables Next ▸ while next-step runs, so it cannot be pressed twice", async () => {
  const { doOps } = await show([
    { target: T, action: "run-workflow", args: { workflow: "feature" } },
    { target: T, action: "advance" },
  ]);
  let finish!: () => void;
  doOps.mockImplementationOnce(() => new Promise((res) => (finish = () => res([{ ok: true, addr: T }]))));
  const next = await screen.findByRole("button", { name: "Next ▸" });
  fireEvent.click(next);
  await waitFor(() => expect(next.hasAttribute("disabled")).toBe(true));
  expect(screen.getByRole("status", { name: "Working" })).toBeTruthy();
  await act(async () => finish());
  await waitFor(() => expect(screen.getByRole("button", { name: "Next ▸" }).hasAttribute("disabled")).toBe(false));
});

it("opens a done step's session, leaving the task's other sessions to the tree", async () => {
  const { sessions } = await show([
    { target: T, action: "start-session", args: { title: "Side quest" } },
    { target: T, action: "run-workflow", args: { workflow: "quick-fix", autopilot: true } },
    { target: T, action: "advance" },
  ]);
  const [side, implement] = sessions.map((s) => s.addr);

  fireEvent.click(await screen.findByText("implement"));
  expect(getFocus()).toBe(implement);
  expect(side).not.toBe(implement);
  expect(screen.queryByText("Side quest")).toBeNull();
});

it("expands a fan-out step into its sub-tasks, each opening its session or the sub-task", async () => {
  const sub = (name: string): TreeItem => ({ addr: `${T}/${name}`, kind: "task", title: `Sub ${name}`, status: "active", children: [], sessions: [] });
  await show(
    [
      { target: T, action: "create-subtask", args: { name: "pr1" } },
      { target: T, action: "create-subtask", args: { name: "pr2" } },
      { target: `${T}/pr1`, action: "start-session", args: { title: "Implement" } },
      { target: T, action: "run-workflow", args: { workflow: "feature" } },
      { target: T, action: "advance" },
      { target: T, action: "next-step" },
    ],
    [sub("pr1"), sub("pr2")],
  );

  const row = (await screen.findByText("0/2")).closest("button")!;
  expect(screen.queryByText("Sub pr1")).toBeNull();
  fireEvent.click(row);
  expect(row.getAttribute("aria-expanded")).toBe("true");

  fireEvent.click(screen.getByText("Sub pr1"));
  expect(getFocus()).toMatch(/^session:/);
  fireEvent.click(screen.getByText("Sub pr2"));
  await waitFor(() => expect(getFocus()).toBe(`${T}/pr2`));
});

it("renames the task from its title: Enter sends rename, Escape cancels", async () => {
  const { doOps } = await show();
  const title = screen.getByText("Fix login");
  await waitFor(() => expect(title.getAttribute("title")).toBe("Double-click to rename"));

  fireEvent.doubleClick(title);
  fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "Faster boot" } });
  fireEvent.keyDown(screen.getByLabelText("Task title"), { key: "Escape" });
  expect(doOps).not.toHaveBeenCalled();

  fireEvent.doubleClick(screen.getByText("Fix login"));
  fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "  Faster boot " } });
  fireEvent.keyDown(screen.getByLabelText("Task title"), { key: "Enter" });
  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: T, action: "rename", args: { title: "Faster boot" } }]));
});

it("picks the task's status from the chip's list of the user's statuses", async () => {
  const { doOps } = await show([], [], { stage: "Todo" });
  fireEvent.keyDown(await screen.findByRole("button", { name: "Status" }), { key: "Enter" });
  const options = await screen.findAllByRole("menuitemradio");
  expect(options.map((o) => o.textContent)).toEqual(["Todo", "In progress", "In review", "Done"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "In review" }));
  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: T, action: "set-stage", args: { stage: "In review" } }]));
});

it("lists a status the user removed first, marked as not in the list", async () => {
  await show([], [], { stage: "Review" });
  fireEvent.keyDown(await screen.findByRole("button", { name: "Status" }), { key: "Enter" });
  const options = await screen.findAllByRole("menuitemradio");
  expect(options[0].textContent).toBe("Review (not in list)");
});

it("shows an archived task's status without a menu to change it", async () => {
  await show([{ target: T, action: "archive" }], [], { stage: "Done", status: "archived" });
  expect(await screen.findByText("Done")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Status" })).toBeNull();
});
