import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Comment } from "@/comments/model";
import { ClientProvider } from "@/lib/react";
import type { Client, L8Event, Node, Op } from "@/lib/types";
import { Changes } from ".";
import type { Diff } from "./model";

afterEach(cleanup);

const diff: Diff = {
  mode: "all",
  base: "main",
  added: 1,
  deleted: 1,
  files: [
    {
      path: "main.go",
      status: "modified",
      added: 1,
      deleted: 1,
      hunks: [
        {
          header: "@@ -1,2 +1,2 @@",
          oldStart: 1,
          newStart: 1,
          lines: [
            { kind: "ctx", old: 1, new: 1, text: "package main" },
            { kind: "del", old: 2, text: "func old() {}" },
            { kind: "add", new: 2, text: "func serve() {}" },
          ],
        },
      ],
    },
  ],
};

const comment: Comment = {
  addr: "comment:aaaa0001",
  target: "diff",
  task: "task:feat",
  path: "main.go",
  line: 2,
  lineEnd: 2,
  side: "new",
  body: "Name it Serve",
  status: "open",
  author: "user",
  createdAt: "2026-11-27T10:00:00Z",
};

function fakeClient(ops: Op[]): Client {
  const task: Node = {
    addr: "task:feat",
    kind: "task",
    title: "feat",
    fields: { status: "active", comments: [comment] },
    children: [{ addr: "session:9c41e0aa", kind: "session", title: "Implement", status: "idle" }],
    actions: [{ name: "add-comment", help: "" }, { name: "send-comments", help: "" }],
  };
  return {
    mode: "mock",
    label: "fake",
    getNode: async (addr) => (addr === "task:feat" ? task : { ...task, addr, kind: "comment", fields: {}, children: [] }),
    getJSON: async <T,>() => diff as T,
    doOps: vi.fn(async (list: Op[]) => (ops.push(...list), list.map((o) => ({ ok: true, addr: o.target })))),
    raw: async () => new Blob(),
    subscribe: () => () => {},
  };
}

it("shows diff comments under their line and adds one from a line number", async () => {
  const ops: Op[] = [];
  render(
    <ClientProvider client={fakeClient(ops)}>
      <Changes addr="task:feat" />
    </ClientProvider>,
  );
  expect(await screen.findByText("Name it Serve")).toBeTruthy();
  expect(screen.getAllByText("2").find((td) => td.className.includes("commented"))).toBeTruthy();

  fireEvent.click(await screen.findByRole("button", { name: /Send 1 comment to Implement/ }));
  expect(ops.at(-1)).toEqual({ target: "task:feat", action: "send-comments", args: { session: "session:9c41e0aa" } });

  const deleted = screen.getAllByTitle("Comment on this line").find((td) => td.textContent === "2" && td.parentElement?.textContent?.includes("old"))!;
  fireEvent.click(deleted);
  fireEvent.change(screen.getByPlaceholderText("Comment for the agent"), { target: { value: "Why remove it?" } });
  fireEvent.keyDown(screen.getByPlaceholderText("Comment for the agent"), { key: "Enter", metaKey: true });
  expect(ops.at(-1)).toEqual({
    target: "task:feat",
    action: "add-comment",
    args: { path: "main.go", side: "old", line: 2, lineEnd: 2, quote: "func old() {}", body: "Why remove it?" },
  });
});

it("reads the diff again only when the task's git state moves", async () => {
  const listeners = new Set<(e: L8Event) => void>();
  const fields: Record<string, unknown> = { status: "active", git: { head: "a1b2c3d", changed: 1 } };
  const getJSON = vi.fn(async () => diff);
  const client: Client = {
    ...fakeClient([]),
    getNode: async (addr) => ({ addr, kind: "task", title: "feat", fields: { ...fields }, children: [], actions: [] }),
    getJSON: getJSON as Client["getJSON"],
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
  };
  const touch = (f: Record<string, unknown>) => act(async () => (Object.assign(fields, f), listeners.forEach((l) => l({ type: "node", data: { addrs: ["task:feat"] } }))));
  render(
    <ClientProvider client={client}>
      <Changes addr="task:feat" />
    </ClientProvider>,
  );
  await screen.findAllByText("main.go");
  await act(() => new Promise((r) => setTimeout(r, 0)));
  const mounted = getJSON.mock.calls.length;

  await touch({ status: "active", title: "renamed" });
  await touch({ git: { head: "a1b2c3d", changed: 1 } });
  expect(getJSON).toHaveBeenCalledTimes(mounted);

  await touch({ git: { head: "e4f5a6b", changed: 0 } });
  await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(mounted + 1));
});

it("scrolls to a file in its own changes when another tab shows the same file", async () => {
  const scrolled: Element[] = [];
  const before = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
  try {
    render(
      <ClientProvider client={fakeClient([])}>
        <div data-testid="other" style={{ visibility: "hidden" }}>
          <Changes addr="task:other" />
        </div>
        <div data-testid="this">
          <Changes addr="task:feat" />
        </div>
      </ClientProvider>,
    );
    const mine = screen.getByTestId("this");
    await waitFor(() => expect(mine.querySelectorAll("section")).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("other").querySelectorAll("section")).toHaveLength(1));

    fireEvent.click([...mine.querySelectorAll("button")].find((b) => b.textContent?.includes("main.go"))!);

    expect(scrolled).toHaveLength(1);
    expect(mine.contains(scrolled[0])).toBe(true);
  } finally {
    Element.prototype.scrollIntoView = before;
  }
});
