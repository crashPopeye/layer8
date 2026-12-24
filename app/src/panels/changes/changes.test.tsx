import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Comment } from "@/comments/model";
import { ClientProvider } from "@/lib/react";
import type { Client, L8Event, Node, Op } from "@/lib/types";
import { Changes } from ".";
import type { Diff, DiffFile, Line } from "./model";

afterEach(cleanup);

Blob.prototype.stream ??= function (this: Blob) {
  const blob = this;
  return new ReadableStream({
    start(controller) {
      const reader = new FileReader();
      reader.onload = () => {
        controller.enqueue(new Uint8Array(reader.result as ArrayBuffer));
        controller.close();
      };
      reader.readAsArrayBuffer(blob);
    },
  });
};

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

function fakeClient(ops: Op[], shown: Diff = diff, comments: Comment[] = [comment]): Client {
  const task: Node = {
    addr: "task:feat",
    kind: "task",
    title: "feat",
    fields: { status: "active", comments },
    children: [{ addr: "session:9c41e0aa", kind: "session", title: "Implement", status: "idle" }],
    actions: [{ name: "add-comment", help: "" }, { name: "send-comments", help: "" }],
  };
  return {
    mode: "mock",
    label: "fake",
    getNode: async (addr) => (addr === "task:feat" ? task : { ...task, addr, kind: "comment", fields: {}, children: [] }),
    getJSON: async <T,>() => shown as T,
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

function show(shown: Diff) {
  return render(
    <ClientProvider client={fakeClient([], shown)}>
      <Changes addr="task:feat" />
    </ClientProvider>,
  );
}

const colored = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-code] span[style*='--shiki-dark']");

it("colors the code", async () => {
  const { container } = show(diff);
  await waitFor(() => expect(colored(container)).toBeTruthy(), { timeout: 20_000 });
  expect(screen.getAllByRole("cell").map((td) => td.textContent)).toContain("-func old() {}");
}, 30_000);

it("starts a large file collapsed and expands it from the file list", async () => {
  const lines: Line[] = Array.from({ length: 1501 }, (_, i) => ({ kind: "add", new: i + 1, text: `line ${i + 1}` }));
  const file: DiffFile = { path: "deps.lock", status: "added", added: 1501, deleted: 0, hunks: [{ header: "@@", oldStart: 0, newStart: 1, lines }] };
  const before = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = () => {};
  try {
    const { container } = show({ ...diff, files: [file] });
    expect(await screen.findByRole("button", { name: "Show diff (1,501 lines)" })).toBeTruthy();
    expect(container.querySelector("[data-code]")).toBeNull();

    fireEvent.click(container.querySelector("li button")!);

    expect(container.querySelectorAll("[data-code]")).toHaveLength(1501);
  } finally {
    Element.prototype.scrollIntoView = before;
  }
}, 30_000);

it("does not render files again while a commit message is typed", async () => {
  let reads = 0;
  const [file] = diff.files;
  const counting = {
    ...file,
    get hunks() {
      reads++;
      return file.hunks;
    },
  };
  const { container } = show({ ...diff, files: [counting] });
  await waitFor(() => expect(colored(container)).toBeTruthy(), { timeout: 20_000 });
  const settled = reads;

  fireEvent.change(screen.getByPlaceholderText("Commit message"), { target: { value: "feat: serve" } });

  expect(settled).toBeGreaterThan(0);
  expect(reads).toBe(settled);
}, 30_000);

function open(ops: Op[], shown: Diff, comments: Comment[]) {
  Range.prototype.getBoundingClientRect = () => ({ bottom: 20, left: 10 }) as DOMRect;
  return render(
    <ClientProvider client={fakeClient(ops, shown, comments)}>
      <Changes addr="task:feat" />
    </ClientProvider>,
  );
}

const codeOf = (text: string) => [...document.querySelectorAll("[data-code]")].find((el) => el.textContent === text)!;
const underlined = () => [...document.querySelectorAll(".commented-text")].map((el) => el.textContent).join("");

/** The text node and offset of a character of a line. */
function pointIn(el: Element, offset: number): [globalThis.Node, number] {
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let text = texts.nextNode()!;
  for (; offset > text.textContent!.length; text = texts.nextNode()!) offset -= text.textContent!.length;
  return [text, offset];
}

/** Selects characters of a line. */
function selectIn(el: Element, from: number, to: number) {
  getSelection()!.setBaseAndExtent(...pointIn(el, from), ...pointIn(el, to));
}

const plain: Diff = { ...diff, files: [{ ...diff.files[0], path: "notes.unknown" }] };

it("comments on selected code with the button, and keeps the draft when C is pressed", async () => {
  const ops: Op[] = [];
  open(ops, plain, []);
  await waitFor(() => expect(codeOf("func serve() {}")).toBeTruthy());
  selectIn(codeOf("func serve() {}"), 5, 10);
  fireEvent.mouseUp(document);
  fireEvent.click(await screen.findByRole("button", { name: /Comment C/ }));

  const box = screen.getByPlaceholderText("Comment for the agent");
  expect(underlined()).toBe("serve");
  fireEvent.change(box, { target: { value: "Name it Serve" } });
  selectIn(codeOf("package main"), 0, 7);
  fireEvent.keyDown(document.body, { key: "c" });
  expect((screen.getByPlaceholderText("Comment for the agent") as HTMLTextAreaElement).value).toBe("Name it Serve");

  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  expect(ops).toEqual([
    {
      target: "task:feat",
      action: "add-comment",
      args: { path: "notes.unknown", side: "new", line: 2, lineEnd: 2, col: 6, colEnd: 10, quote: "serve", body: "Name it Serve" },
    },
  ]);
});

it("comments on selected code with C, and hides the button once nothing is selected", async () => {
  open([], plain, []);
  await waitFor(() => expect(codeOf("func serve() {}")).toBeTruthy());
  selectIn(codeOf("func serve() {}"), 5, 10);
  fireEvent.keyUp(document, { key: "ArrowRight", shiftKey: true });
  await screen.findByRole("button", { name: /Comment C/ });
  getSelection()!.removeAllRanges();
  fireEvent.mouseUp(document);
  await waitFor(() => expect(screen.queryByRole("button", { name: /Comment C/ })).toBeNull());

  selectIn(codeOf("func old() {}"), 5, 8);
  fireEvent.keyDown(document.body, { key: "c" });
  expect(screen.getByPlaceholderText("Comment for the agent")).toBeTruthy();
  expect(underlined()).toBe("old");
});

it("underlines the exact words of a comment until the line changes", async () => {
  const words = { ...comment, col: 6, colEnd: 10, quote: "serve" };
  const first = open([], diff, [words]);
  await screen.findByText("Name it Serve", { selector: "p" });
  expect(underlined()).toBe("serve");
  first.unmount();

  open([], diff, [{ ...words, quote: "Serve" }]);
  await screen.findByText("Name it Serve", { selector: "p" });
  expect(underlined()).toBe("");
  expect(document.querySelector(".commented")).toBeTruthy();
});

it("shows a comment on a base context line once side by side, and lists the ones outside the diff", async () => {
  const base: Comment = { ...comment, addr: "comment:aaaa0002", side: "old", line: 1, lineEnd: 1, body: "Rename the package" };
  const gone: Comment = { ...comment, addr: "comment:aaaa0003", line: 90, lineEnd: 90, body: "Line that left" };
  open([], diff, [base, gone]);
  await screen.findByText("Rename the package");
  fireEvent.click(screen.getByTitle("Side by side"));
  expect(screen.getAllByText("Rename the package")).toHaveLength(1);
  expect(screen.getByText("Rename the package").closest("section")).toBeTruthy();
  expect(screen.getByText("Not in this diff").parentElement?.textContent).toContain("Line that left");
  expect(screen.getByText("Not in this diff").parentElement?.textContent).not.toContain("Rename the package");
});

it("marks the changed words of a line in both layouts, along with a comment on them", async () => {
  open([], diff, [{ ...comment, col: 6, colEnd: 10, quote: "serve" }]);
  await screen.findByText("Name it Serve", { selector: "p" });
  const textsOf = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.textContent);
  const expectMarks = () => {
    expect(textsOf(".changed-del")).toEqual(["old"]);
    expect(textsOf(".changed-add")).toEqual(["serve"]);
    expect(textsOf(".changed-add.commented-text")).toEqual(["serve"]);
  };
  expectMarks();
  fireEvent.click(screen.getByTitle("Side by side"));
  expectMarks();
});
