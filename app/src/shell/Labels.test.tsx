import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider, useNode } from "@/lib/react";
import { Composer } from "@/panels/session/composer";
import { SessionTab } from "@/panels/session";
import { ItemView } from "@/panels/session/transcript";
import { copyable } from "@/lib/label-targets";
import { layout } from "@/test-layout";
import { Labels, useLabelling } from "./Labels";
import { SettingsDialog, setSettingsOpen } from "./Settings";
import { Toasts } from "./Toasts";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

let restore = () => {};
beforeEach(() => {
  // Every element has its own place, one under the other, so nothing covers anything.
  const places = new Map<Element, number>();
  restore = layout((el) => {
    if (!el.matches("button, input, textarea, a, [role=tab], [data-copy]")) return null;
    if (!places.has(el)) places.set(el, places.size);
    const i = places.get(el)!;
    return [(i % 10) * 100, Math.floor(i / 10) * 20, 90, 18];
  });
});
afterEach(() => {
  act(() => setSettingsOpen(false, "Appearance"));
  cleanup();
  restore();
  vi.restoreAllMocks();
});

const Loaded = () => (useNode("ui:settings", 0).node ? <i data-testid="loaded" /> : null);

async function setup(children: ReactNode, { client = mockClient([], { labelMode: true }) } = {}) {
  const view = render(
    <ClientProvider client={client}>
      <Labels />
      <Loaded />
      {children}
    </ClientProvider>,
  );
  await screen.findByTestId("loaded");
  return view;
}

const tags = () => [...document.querySelectorAll<HTMLElement>("[data-label-layer] kbd")].map((k) => k.textContent);
const key = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const open = () => key(";", { metaKey: true });

/** Types the label of el, found by its place among the targets. */
function typeLabel(el: HTMLElement) {
  const { left, top } = el.getBoundingClientRect();
  const tag = [...document.querySelectorAll<HTMLElement>("[data-label-layer] kbd")].find((k) => k.style.transform === `translate(${left}px, ${top}px)`)!;
  for (const letter of tag.textContent!) key(letter);
}

it("opens from a field, whose text and selection stay, and presses by label", async () => {
  const click = vi.fn();
  await setup(
    <>
      <textarea aria-label="field" defaultValue="Also add" />
      <button onClick={click}>Go</button>
    </>,
  );
  const field = screen.getByLabelText<HTMLTextAreaElement>("field");
  field.focus();
  field.setSelectionRange(2, 4);
  expect(open()).toBe(false);
  expect(tags()).toEqual(["a", "s"]);
  expect(document.documentElement.dataset.labels).toBe("press");
  expect(document.activeElement).toBe(field);
  expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Also add", 2, 4]);

  expect(key("s")).toBe(false);
  expect(click).toHaveBeenCalledTimes(1);
  expect(tags()).toEqual([]);
  expect(document.documentElement.dataset.labels).toBeUndefined();
  expect(field.value).toBe("Also add");
});

it("narrows two-letter labels and takes a letter back", async () => {
  const click = vi.fn();
  await setup(Array.from({ length: 30 }, (_, i) => <button key={i} onClick={() => click(i)} />));
  open();
  const shown = () => [...document.querySelectorAll<HTMLElement>("[data-label-layer] kbd")].filter((k) => k.style.visibility === "visible").length;
  expect(shown()).toBe(30);
  key("m");
  expect(shown()).toBe(6);
  key("Backspace");
  expect(shown()).toBe(30);
  key("m");
  key("s");
  expect(click.mock.calls).toEqual([[25]]);
});

it("opens with f outside a field, and types it in one", async () => {
  await setup(
    <>
      <textarea aria-label="field" />
      <button>Go</button>
    </>,
  );
  screen.getByLabelText("field").focus();
  expect(key("f")).toBe(true);
  expect(tags()).toEqual([]);
  screen.getByText("Go").focus();
  expect(key("F", { shiftKey: true })).toBe(true);
  expect(key("f", { repeat: true })).toBe(true);
  expect(tags()).toEqual([]);
  expect(key("f")).toBe(false);
  expect(tags()).toEqual(["a", "s"]);
});

it("labels only the open dialog", async () => {
  await setup(
    <>
      <button>Page</button>
      <div role="dialog" data-state="open">
        <button>One</button>
        <button>Two</button>
      </div>
    </>,
  );
  key("f");
  expect(tags()).toEqual(["a", "s"]);
});

it("closes on Esc, on its shortcut, on a real click and when the window loses the focus", async () => {
  const listen = vi.spyOn(window, "addEventListener");
  await setup(<button>Go</button>);
  const onPointer = listen.mock.calls.find(([type]) => type === "pointerdown")![1] as (e: Partial<PointerEvent>) => void;
  const ways = [
    () => key("Escape"),
    () => key("[", { ctrlKey: true }),
    () => open(),
    () => act(() => onPointer({ isTrusted: true })),
    () => fireEvent.blur(window),
  ];
  for (const way of ways) {
    open();
    expect(tags()).toEqual(["a"]);
    way();
    expect(tags()).toEqual([]);
    expect(document.documentElement.dataset.labels).toBeUndefined();
  }
});

it("puts a label beside the one it would cover, inside the window", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(24);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(18);
  await setup(
    <>
      <button data-box="0 0 20 20" />
      <button data-box="20 0 20 20" />
      <button data-box={`${innerWidth - 42} 0 20 20`} />
      <button data-box={`${innerWidth - 20} 0 20 20`} />
    </>,
  );
  open();
  const lefts = [...document.querySelectorAll<HTMLElement>("[data-label-layer] kbd")].map((k) => parseFloat(k.style.transform.slice("translate(".length)));
  expect(lefts).toEqual([0, 25, innerWidth - 42, innerWidth - 67]);
});

it("does not open with nothing to press, and closes once nothing is left", async () => {
  await setup(<p>text</p>);
  open();
  expect(document.documentElement.dataset.labels).toBeUndefined();
  cleanup();

  await setup(<button>Go</button>);
  open();
  expect(tags()).toEqual(["a"]);
  screen.getByText("Go").setAttribute("data-box", "0 5000 10 10");
  await waitFor(() => expect(document.documentElement.dataset.labels).toBeUndefined());
});

it("closes also when the press throws", async () => {
  await setup(<button>Go</button>);
  screen.getByText("Go").click = () => {
    throw new Error("boom");
  };
  open();
  const onError = vi.fn((e: ErrorEvent) => e.preventDefault());
  window.addEventListener("error", onError);
  key("a");
  window.removeEventListener("error", onError);
  expect(onError).toHaveBeenCalled();
  expect(tags()).toEqual([]);
});

it("mounts what waits for a hover before it looks for targets", async () => {
  const Row = () => (useLabelling() ? <button>Icon</button> : null);
  await setup(<Row />);
  open();
  expect(screen.getByText("Icon")).toBeTruthy();
  expect(tags()).toEqual(["a"]);
  key("Escape");
  expect(screen.queryByText("Icon")).toBeNull();
});

it("does nothing while the setting is off", async () => {
  await setup(<button>Go</button>, { client: mockClient() });
  expect(open()).toBe(true);
  expect(key("f")).toBe(true);
  expect(tags()).toEqual([]);
});

it("leaves its shortcut to the settings while they record it", async () => {
  const client = mockClient([], { labelMode: true });
  const doOps = vi.spyOn(client, "doOps");
  await setup(<SettingsDialog />, { client });
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  fireEvent.click(await screen.findByRole("button", { name: "⌘N" }));
  open();
  expect(tags()).toEqual([]);
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:settings", action: "bind", args: { command: "new-task", key: "⌘;" } }]);
});

/** A client whose session waits for the user to allow a command. */
async function waiting() {
  const client = mockClient(
    [
      { target: "app", action: "add-project", args: { path: "/src/api" } },
      { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    ],
    { labelMode: true },
  );
  const [r] = await client.doOps([{ target: "task:uploads", action: "start-session", args: { prompt: "Rate-limit uploads" } }]);
  return { client, session: r.addr };
}

it("does not let a and d answer an approval", async () => {
  const { client, session } = await waiting();
  const elsewhere = vi.fn();
  await setup(
    <>
      <button onClick={elsewhere}>Elsewhere</button>
      <SessionTab session={session} task="task:uploads" />
    </>,
    { client },
  );
  await screen.findByRole("alertdialog", {}, { timeout: 5000 });
  const doOps = vi.spyOn(client, "doOps");
  (document.activeElement as HTMLElement).blur();
  const answers = () => doOps.mock.calls.flatMap(([ops]) => ops).filter((o) => /approve|allow|deny|answer/.test(o.action));

  // Only one target in sight: d is no label, and a presses it.
  document.querySelectorAll("button, textarea, input, a").forEach((el) => el.textContent !== "Elsewhere" && el.setAttribute("data-box", "0 5000 10 10"));
  open();
  expect(tags()).toEqual(["a"]);
  key("d");
  key("a");
  expect(elsewhere).toHaveBeenCalledTimes(1);
  // Held a little too long: the labels are closed, and the approval still waits.
  expect(key("a", { repeat: true })).toBe(false);
  expect(answers()).toEqual([]);

  // The same key answers once the labels are closed, so the test would see it.
  key("d");
  await waitFor(() => expect(answers()).toHaveLength(1));
});

it("does not arm the interrupt with the Esc that closes it", async () => {
  const { client, session } = await waiting();
  const sessions = [(await client.getNode(session, 0)) as never];
  await setup(<Composer task="task:uploads" session={session} sessions={sessions} />, { client });
  const doOps = vi.spyOn(client, "doOps");
  const box = await screen.findByLabelText<HTMLTextAreaElement>("Message");
  box.focus();
  open();
  key("Escape");
  // Held: its repeats neither leave the box nor interrupt.
  key("Escape", { repeat: true });
  key("Escape", { repeat: true });
  expect(document.activeElement).toBe(box);
  key("Escape");
  expect(document.activeElement).not.toBe(box);
  expect(doOps.mock.calls.flatMap(([ops]) => ops).filter((o) => o.action === "interrupt")).toEqual([]);
});

const questions = {
  kind: "approval" as const,
  key: "e1",
  id: 9,
  tool: "AskUserQuestion",
  input: { questions: [{ question: "Which?", options: [{ label: "One" }, { label: "Two" }] }] },
  decision: "pending",
};

it("keeps its keys from the questions form, also when both mount at once", async () => {
  await setup(<ItemView item={questions} answer={vi.fn()} pending={new Set([9])} />);
  const other = screen.getByPlaceholderText<HTMLInputElement>("Other…");
  other.focus();
  open();
  key("1");
  key("Escape");
  expect(document.activeElement).toBe(other);
  expect(screen.getByRole("button", { name: /One/ }).getAttribute("aria-pressed")).toBe("false");

  open();
  typeLabel(screen.getByRole("button", { name: /Two/ }));
  expect(screen.getByRole("button", { name: /Two/ }).getAttribute("aria-pressed")).toBe("true");
});

describe("copy", () => {
  const clipboard = (writeText: (text: string) => Promise<void>) => {
    const spy = vi.fn(writeText);
    Object.assign(navigator, { clipboard: { writeText: spy } });
    return spy;
  };
  const Chat = () => (
    <>
      <textarea aria-label="field" defaultValue="Also add" />
      <button>Go</button>
      <div className="transcript">
        <p {...copyable("one\ntwo")}>one</p>
        <p {...copyable("three")}>three</p>
      </div>
      <Toasts />
    </>
  );
  const dismiss = () => screen.queryAllByLabelText("Dismiss").forEach((b) => fireEvent.click(b));
  afterEach(() => {
    delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it("copies with ⌘; and y from a field, whose text, selection and focus stay", async () => {
    const writeText = clipboard(() => Promise.resolve());
    await setup(<Chat />);
    const field = screen.getByLabelText<HTMLTextAreaElement>("field");
    field.focus();
    field.setSelectionRange(2, 4);
    open();
    expect(document.documentElement.dataset.labels).toBe("press");
    expect(key("y")).toBe(false);
    expect(document.documentElement.dataset.labels).toBe("copy");
    expect(tags()).toEqual(["a", "s"]);
    expect(key("y")).toBe(false);
    expect(tags()).toEqual(["a", "s"]);
    expect(key("a")).toBe(false);
    // Held a little too long: its repeats do not go into the field.
    expect(key("a", { repeat: true })).toBe(false);
    // Within the key press, as WebKit wants.
    expect(writeText.mock.calls).toEqual([["one\ntwo"]]);
    expect(tags()).toEqual([]);
    expect(document.documentElement.dataset.labels).toBeUndefined();
    expect(document.activeElement).toBe(field);
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Also add", 2, 4]);
    expect(await screen.findByText("Copied")).toBeTruthy();
    dismiss();
  });

  it("opens with y outside a field, and types it in one", async () => {
    const writeText = clipboard(() => Promise.resolve());
    await setup(<Chat />);
    screen.getByLabelText("field").focus();
    expect(key("y")).toBe(true);
    expect(tags()).toEqual([]);
    screen.getByText("Go").focus();
    expect(key("y")).toBe(false);
    key("s");
    expect(writeText.mock.calls).toEqual([["three"]]);
    await screen.findByText("Copied");
    dismiss();
  });

  it("says why a copy failed", async () => {
    clipboard(() => Promise.reject(new Error("not allowed")));
    await setup(<Chat />);
    key("y");
    key("a");
    expect(await screen.findByText("Copy failed: not allowed")).toBeTruthy();
    expect(screen.queryByText("Copied")).toBeNull();
    dismiss();
  });

  it("says there is nothing to copy", async () => {
    await setup(
      <>
        <textarea aria-label="field" />
        <Toasts />
      </>,
    );
    screen.getByLabelText("field").focus();
    open();
    key("y");
    // Held: the labels are closed already, and its repeats still do not go into the field.
    expect(key("y", { repeat: true })).toBe(false);
    expect(screen.getByText("Nothing to copy in sight")).toBeTruthy();
    expect(document.documentElement.dataset.labels).toBeUndefined();
    dismiss();
  });

  it("does not show what waits for a hover", async () => {
    clipboard(() => Promise.resolve());
    const Row = () => (useLabelling() ? <button>Icon</button> : null);
    await setup(
      <>
        <Chat />
        <Row />
      </>,
    );
    open();
    expect(screen.getByText("Icon")).toBeTruthy();
    key("y");
    expect(screen.queryByText("Icon")).toBeNull();
  });

  it("does nothing while the setting is off", async () => {
    await setup(<Chat />, { client: mockClient() });
    expect(key("y")).toBe(true);
    expect(tags()).toEqual([]);
  });

  it("copies the command that waits for an approval without answering it", async () => {
    const writeText = clipboard(() => Promise.resolve());
    const { client, session } = await waiting();
    await setup(<SessionTab session={session} task="task:uploads" />, { client });
    const card = await screen.findByRole("alertdialog", {}, { timeout: 5000 });
    const doOps = vi.spyOn(client, "doOps");
    const command = card.querySelector<HTMLElement>("[data-copy]")!;
    (document.activeElement as HTMLElement).blur();
    key("y");
    typeLabel(command);
    expect(writeText.mock.calls).toEqual([[command.textContent]]);
    // Held a little too long, as when the label is a.
    expect(key("a", { repeat: true })).toBe(false);
    expect(doOps).not.toHaveBeenCalled();
  });
});
