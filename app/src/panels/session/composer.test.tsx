import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { arm } from "@/lib/armed";
import { mockClient } from "@/lib/mock";
import { nodeStore } from "@/lib/node-store";
import { ClientProvider } from "@/lib/react";
import { Composer, subtaskName } from "./composer";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
  arm("task:uploads", null);
});

it("names a sub-task from the first words of the prompt", () => {
  expect(subtaskName("Fix the flaky upload test, then push")).toBe("fix-the-flaky-upload");
  expect(subtaskName("  !!  ")).toBe("session");
});

it("starts a new session in a new sub-task worktree", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
  ]);
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );

  fireEvent.keyDown(await screen.findByTitle(/^uploads on main/), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemradio", { name: "New sub-task worktree" }));
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Retry failed uploads" } });
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() =>
    expect(doOps.mock.calls.map(([[op]]) => [op.target, op.action])).toEqual([
      ["task:uploads", "create-subtask"],
      ["task:uploads/retry-failed-uploads", "start-session"],
    ]),
  );
  expect(doOps.mock.calls[0][0][0].args).toEqual({ name: "retry-failed-uploads" });
  expect(doOps.mock.calls[1][0][0].args).toMatchObject({ prompt: "Retry failed uploads" });
});

it("sends now with ⌘⏎ while the session runs", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    { target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } },
  ]);
  const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={session} sessions={[]} />
    </ClientProvider>,
  );

  await screen.findByTitle("Send now (⌘⏎)");
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Use a token bucket" } });
  fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", metaKey: true });

  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: session, action: "say", args: { text: "Use a token bucket", now: true } }]));
});

function uploads(...seed: { target: string; action: string; args?: unknown }[]) {
  return mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    ...seed,
  ]);
}

it("starts the armed workflow with the first message, then disarms", async () => {
  const client = uploads();
  arm("task:uploads", { workflow: "quick-fix", autopilot: true });
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );

  expect(screen.getByText(/quick-fix/)).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Autopilot" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Retry failed uploads" } });
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() => expect(screen.queryByText(/quick-fix/)).toBeNull());
  expect(doOps.mock.calls).toEqual([
    [[{ target: "task:uploads", action: "run-workflow", args: { workflow: "quick-fix", autopilot: true, prompt: "Retry failed uploads" } }]],
  ]);
});

it("starts a plain session once the chip is dismissed", async () => {
  const client = uploads();
  arm("task:uploads", { workflow: "quick-fix", autopilot: false });
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );

  fireEvent.click(screen.getByTitle("Don't run this workflow"));
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Retry failed uploads" } });
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() => expect(doOps.mock.calls.map(([[op]]) => op.action)).toEqual(["start-session"]));
});

it("ignores the armed workflow in a composer bound to a session", async () => {
  const client = uploads({ target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } });
  const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
  arm("task:uploads", { workflow: "quick-fix", autopilot: false });
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={session} sessions={[]} />
    </ClientProvider>,
  );

  expect(screen.queryByText(/quick-fix/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Use a token bucket" } });
  fireEvent.click(screen.getByTitle("Send (⏎)"));

  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: session, action: "say", args: { text: "Use a token bucket" } }]));
  expect(doOps.mock.calls.some(([ops]) => ops.some((op) => op.action === "run-workflow"))).toBe(false);
});

it("scrolls the selected suggestion into view", async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  render(
    <ClientProvider client={uploads()}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );

  const box = screen.getByLabelText("Message");
  fireEvent.change(box, { target: { value: "/", selectionStart: 1 } });
  await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(4));
  for (let i = 0; i < 3; i++) fireEvent.keyDown(box, { key: "ArrowDown" });

  await waitFor(() => expect(scroll.mock.contexts.at(-1)).toBe(screen.getAllByRole("option")[3]));
  for (let i = 0; i < 4; i++) fireEvent.keyDown(box, { key: "ArrowUp" });
  await waitFor(() => expect(scroll.mock.contexts.at(-1)).toBe(screen.getAllByRole("option").at(-1)));
});

it("starts sessions with the default settings but never the autopilot default", async () => {
  const client = mockClient(
    [
      { target: "app", action: "add-project", args: { path: "/src/api" } },
      { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    ],
    { defaults: { autopilot: "true", model: "opus" } },
  );
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );

  await screen.findByText(/opus/i);
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Retry failed uploads" } });
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() => expect(doOps).toHaveBeenCalled());
  const args = doOps.mock.calls[0][0][0].args as Record<string, unknown>;
  expect(args).toMatchObject({ model: "opus", prompt: "Retry failed uploads" });
  expect(args).not.toHaveProperty("autopilot");
});

async function running() {
  const client = uploads({ target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } });
  const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={session} sessions={[]} />
    </ClientProvider>,
  );
  await screen.findByTitle("Interrupt (Esc Esc)");
  const box = screen.getByLabelText("Message");
  box.focus();
  const interrupts = () => doOps.mock.calls.filter(([ops]) => ops.some((op) => op.action === "interrupt"));
  return { box, session, interrupts };
}

it("leaves the input on Esc without interrupting", async () => {
  const { box, interrupts } = await running();
  fireEvent.keyDown(box, { key: "Escape" });

  expect(document.activeElement).not.toBe(box);
  expect(interrupts()).toEqual([]);
});

it("interrupts the running session on a second Esc outside the input", async () => {
  const { box, session, interrupts } = await running();
  fireEvent.keyDown(box, { key: "Escape" });
  fireEvent.keyDown(document.body, { key: "Escape" });

  await waitFor(() => expect(interrupts()).toEqual([[[{ target: session, action: "interrupt", args: undefined }]]]));
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(interrupts()).toHaveLength(1);
});

it("does not interrupt when the second Esc comes too late", async () => {
  const { box, interrupts } = await running();
  const now = vi.spyOn(Date, "now");
  now.mockReturnValue(1_000_000);
  fireEvent.keyDown(box, { key: "Escape" });
  now.mockReturnValue(1_000_700);
  fireEvent.keyDown(document.body, { key: "Escape" });
  now.mockRestore();

  expect(interrupts()).toEqual([]);
});

it("closes the suggestions on Esc and keeps the input focused", async () => {
  render(
    <ClientProvider client={uploads()}>
      <Composer task="task:uploads" session={null} sessions={[]} />
    </ClientProvider>,
  );
  const box = screen.getByLabelText("Message");
  box.focus();
  fireEvent.change(box, { target: { value: "/", selectionStart: 1 } });
  await screen.findByRole("listbox");
  fireEvent.keyDown(box, { key: "Escape" });

  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(document.activeElement).toBe(box);
});

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
const clip = (text: string) => ({ clipboardData: { files: [], getData: () => text } });

async function composer(session = true) {
  const client = uploads(...(session ? [{ target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } }] : []));
  const addr = session ? (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr : null;
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <Composer task="task:uploads" session={addr} sessions={[]} />
    </ClientProvider>,
  );
  const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
  return { box, session: addr, doOps };
}

it("collapses a large paste into a label and keeps a small one as text", async () => {
  const { box } = await composer();
  expect(fireEvent.paste(box, clip(lines(3)))).toBe(true);
  expect(box.value).toBe("");

  expect(fireEvent.paste(box, clip(lines(11).replace(/\n/g, "\r\n")))).toBe(false);
  expect(box.value).toBe("[Pasted text #1 +11 lines]");
  expect(fireEvent.paste(box, clip("x".repeat(1200)))).toBe(false);
  expect(box.value).toBe("[Pasted text #1 +11 lines][Pasted text #2 +1200 chars]");
});

it("removes a label whole with Backspace", async () => {
  const { box } = await composer();
  fireEvent.paste(box, clip(lines(11)));
  expect(box.selectionStart).toBe(box.value.length);
  fireEvent.keyDown(box, { key: "Backspace" });
  expect(box.value).toBe("");
});

it("snaps the caret out of a label", async () => {
  const { box } = await composer();
  fireEvent.paste(box, clip(lines(11)));
  box.setSelectionRange(3, 3);
  fireEvent.select(box);
  expect(box.selectionStart).toBe(0);
});

it("copies a label as its pasted text", async () => {
  const { box } = await composer();
  fireEvent.paste(box, clip(lines(11)));
  box.setSelectionRange(0, box.value.length);
  const setData = vi.fn();
  expect(fireEvent.copy(box, { clipboardData: { setData } })).toBe(false);
  expect(setData).toHaveBeenCalledWith("text/plain", lines(11));
  expect(box.value).toBe("[Pasted text #1 +11 lines]");

  expect(fireEvent.cut(box, { clipboardData: { setData } })).toBe(false);
  expect(box.value).toBe("");
});

it("sends the pasted text and where it is, then numbers pastes from 1 again", async () => {
  const { box, session, doOps } = await composer();
  fireEvent.change(box, { target: { value: "look: ", selectionStart: 6 } });
  box.setSelectionRange(6, 6);
  fireEvent.paste(box, clip(lines(11)));
  expect(box.value).toBe("look: [Pasted text #1 +11 lines]");
  fireEvent.keyDown(box, { key: "Enter" });

  const text = `look: ${lines(11)}`;
  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: session, action: "say", args: { text, pastes: [{ start: 6, end: text.length }] } }]));
  await waitFor(() => expect(box.value).toBe(""));
  fireEvent.paste(box, clip(lines(12)));
  expect(box.value).toBe("[Pasted text #1 +12 lines]");
});

it("starts a new session with the pasted text as its prompt", async () => {
  const { box, doOps } = await composer(false);
  fireEvent.paste(box, clip(lines(11)));
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() => expect(doOps.mock.calls.map(([[op]]) => op.action)).toContain("start-session"));
  const op = doOps.mock.calls.find(([[op]]) => op.action === "start-session")![0][0];
  expect(op.args).toMatchObject({ prompt: lines(11), pastes: [{ start: 0, end: lines(11).length }] });
});

it("still adds a pasted image", async () => {
  const { box } = await composer();
  const file = new File(["png"], "shot.png", { type: "image/png" });
  expect(fireEvent.paste(box, { clipboardData: { files: [file], getData: () => "" } })).toBe(false);
  expect(await screen.findByAltText("shot.png")).toBeTruthy();
});

it("passes the pastes to the armed workflow", async () => {
  arm("task:uploads", { workflow: "quick-fix", autopilot: false });
  const { box, doOps } = await composer(false);
  fireEvent.paste(box, clip(lines(11)));
  fireEvent.click(screen.getByTitle("Start session (⏎)"));

  await waitFor(() =>
    expect(doOps).toHaveBeenCalledWith([
      { target: "task:uploads", action: "run-workflow", args: { workflow: "quick-fix", autopilot: false, prompt: lines(11), pastes: [{ start: 0, end: lines(11).length }] } },
    ]),
  );
});

describe("vim mode", () => {
  async function vim(vimEditor = true) {
    Element.prototype.scrollIntoView ??= () => {};
    const client = mockClient(
      [
        { target: "app", action: "add-project", args: { path: "/src/api" } },
        { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
        { target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } },
      ],
      { vimEditor },
    );
    const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
    const doOps = vi.spyOn(client, "doOps");
    render(
      <ClientProvider client={client}>
        <Composer task="task:uploads" session={session} sessions={[]} />
      </ClientProvider>,
    );
    await waitFor(() => expect(nodeStore(client).get("ui:settings", 0).node).toBeTruthy());
    await screen.findByTitle("Interrupt (Esc Esc)");
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    box.focus();
    const type = (value: string) => {
      fireEvent.change(box, { target: { value, selectionStart: value.length } });
      box.setSelectionRange(value.length, value.length);
    };
    const interrupts = () => doOps.mock.calls.filter(([ops]) => ops.some((op) => op.action === "interrupt"));
    return { box, session, doOps, type, interrupts };
  }

  it("starts in insert mode, and Esc then x deletes a character", async () => {
    const { box, type } = await vim();
    type("abc");
    expect(screen.queryByText("NORMAL")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });

    expect(document.activeElement).toBe(box);
    expect(screen.getByText("NORMAL")).toBeTruthy();
    expect([box.selectionStart, box.selectionEnd]).toEqual([2, 3]);
    expect(fireEvent.keyDown(box, { key: "x" })).toBe(false);
    await waitFor(() => expect(box.value).toBe("ab"));
    expect([box.selectionStart, box.selectionEnd]).toEqual([1, 2]);
  });

  it("moves by WORD and deletes a text object", async () => {
    const { box, type } = await vim();
    type("a.b/c foo bar");
    for (const key of ["Escape", "0", "W"]) fireEvent.keyDown(box, { key });
    expect([box.selectionStart, box.selectionEnd]).toEqual([6, 7]);
    for (const key of ["d", "a", "w"]) expect(fireEvent.keyDown(box, { key })).toBe(false);
    await waitFor(() => expect(box.value).toBe("a.b/c bar"));
    expect([box.selectionStart, box.selectionEnd]).toEqual([6, 7]);
    expect(screen.getByText("NORMAL")).toBeTruthy();
  });

  it("selects with v and shows the mode", async () => {
    const { box, type } = await vim();
    type("foo bar");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "0" });
    fireEvent.keyDown(box, { key: "v" });
    fireEvent.keyDown(box, { key: "e" });
    expect(screen.getByText("VISUAL")).toBeTruthy();
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 3]);
    fireEvent.keyDown(box, { key: "d" });
    await waitFor(() => expect(box.value).toBe(" bar"));
    expect(screen.getByText("NORMAL")).toBeTruthy();
  });

  it("leaves on Esc in normal mode, and a third Esc interrupts", async () => {
    const { box, session, type, interrupts } = await vim();
    type("abc");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(document.activeElement).not.toBe(box);
    expect(interrupts()).toEqual([]);
    fireEvent.keyDown(document.body, { key: "Escape" });

    await waitFor(() => expect(interrupts()).toEqual([[[{ target: session, action: "interrupt", args: undefined }]]]));
  });

  it("takes ⌃[ as Esc: to normal mode, out of the box, then interrupt", async () => {
    const { box, session, type, interrupts } = await vim();
    type("abc");
    expect(fireEvent.keyDown(box, { key: "[", ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(box);
    expect(screen.getByText("NORMAL")).toBeTruthy();
    fireEvent.keyDown(box, { key: "[", ctrlKey: true });
    expect(document.activeElement).not.toBe(box);
    expect(interrupts()).toEqual([]);
    fireEvent.keyDown(document.body, { key: "[", ctrlKey: true });

    await waitFor(() => expect(interrupts()).toEqual([[[{ target: session, action: "interrupt", args: undefined }]]]));
  });

  it("closes the / list on ⌃[ and stays in insert mode", async () => {
    const { box, type } = await vim();
    type("/");
    await screen.findByRole("listbox");
    expect(fireEvent.keyDown(box, { key: "[", ctrlKey: true })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(document.activeElement).toBe(box);
    expect(screen.queryByText("NORMAL")).toBeNull();
  });

  it("leaves ⌃[ alone when vim mode is off", async () => {
    const { box, type, interrupts } = await vim(false);
    type("abc");
    expect(fireEvent.keyDown(box, { key: "[", ctrlKey: true })).toBe(true);
    expect(document.activeElement).toBe(box);
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(document.body, { key: "[", ctrlKey: true });
    expect(interrupts()).toEqual([]);
  });

  it("starts in insert mode again when the box takes the focus back", async () => {
    const { box, type } = await vim();
    type("abc");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByText("NORMAL")).toBeNull();
    box.focus();
    expect(fireEvent.keyDown(box, { key: "x" })).toBe(true);
    expect(box.selectionStart).toBe(box.selectionEnd);
  });

  it("sends on ⏎ in normal mode", async () => {
    const { box, session, doOps, type } = await vim();
    type("Use a token bucket");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Enter" });

    await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: session, action: "say", args: { text: "Use a token bucket" } }]));
  });

  it("forgets a change that a send ends, and . repeats the one before it", async () => {
    const { box, type } = await vim();
    type("a");
    for (const key of ["Escape", "x", "i"]) fireEvent.keyDown(box, { key });
    type("Use a token bucket");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box.value).toBe(""));
    for (const key of ["Escape", "."]) fireEvent.keyDown(box, { key });
    expect(box.value).toBe("");

    fireEvent.keyDown(box, { key: "i" });
    type("Again");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(box.value).toBe(""));
    type("abc");
    for (const key of ["Escape", "."]) fireEvent.keyDown(box, { key });
    await waitFor(() => expect(box.value).toBe("ab"));
  });

  it("lets ⌘⏎ send now in normal mode", async () => {
    const { box, session, doOps, type } = await vim();
    type("Use a token bucket");
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });

    await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: session, action: "say", args: { text: "Use a token bucket", now: true } }]));
  });

  it("shows the / and @ lists only in insert mode", async () => {
    const { box, type } = await vim();
    type("/");
    await screen.findByRole("listbox");
    fireEvent.keyDown(box, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(screen.queryByText("NORMAL")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByText("NORMAL")).toBeTruthy();

    fireEvent.change(box, { target: { value: "x @", selectionStart: 3 } });
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(box, { key: "A" });
    expect(await screen.findByRole("listbox")).toBeTruthy();
  });

  it("pastes before the block in normal mode", async () => {
    const { box, type } = await vim();
    type("ac");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(fireEvent.paste(box, clip("b"))).toBe(false);
    await waitFor(() => expect(box.value).toBe("abc"));
    expect(screen.getByText("NORMAL")).toBeTruthy();
    expect([box.selectionStart, box.selectionEnd]).toEqual([1, 2]);
  });
});
