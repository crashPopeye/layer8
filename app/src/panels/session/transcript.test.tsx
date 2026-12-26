import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "@/lib/label-targets";
import type { Item } from "./model";
import { ItemView, took } from "./transcript";

afterEach(cleanup);

it("shows which session sent a bare skill message and what the skill does", () => {
  const openLauncher = vi.fn();
  const item = { kind: "user" as const, key: "e1", text: "/layer8:plan", by: "session:8c014bce" };
  render(<ItemView item={item} about="(layer8) Writes the plan." openLauncher={openLauncher} answer={vi.fn()} pending={new Set()} />);
  expect(screen.getByText("(layer8) Writes the plan.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "from session:8c014bce" }));
  expect(openLauncher).toHaveBeenCalledWith("session:8c014bce");
});

it("offers to send a queued message now", () => {
  const sendNow = vi.fn();
  const item = { kind: "user" as const, key: "e3", id: "m2", text: "Use a token bucket" };
  const { rerender } = render(<ItemView item={item} queued sendNow={sendNow} answer={vi.fn()} pending={new Set()} />);
  fireEvent.click(screen.getByRole("button", { name: "Send now" }));
  expect(sendNow).toHaveBeenCalledWith("m2");

  rerender(<ItemView item={{ ...item, delivered: true }} sendNow={sendNow} answer={vi.fn()} pending={new Set()} />);
  expect(screen.queryByRole("button", { name: "Send now" })).toBeNull();
});

it("shows a sent paste as its label and opens it on click", () => {
  const pasted = Array.from({ length: 12 }, (_, i) => `row ${i + 1}`).join("\n");
  const text = `look at this:\n${pasted}\nthanks`;
  const item = { kind: "user" as const, key: "e5", text, pastes: [{ start: 14, end: 14 + pasted.length }] };
  render(<ItemView item={item} answer={vi.fn()} pending={new Set()} />);
  const toggle = screen.getByRole("button", { name: "[Pasted text #1 +12 lines]" });
  expect(screen.queryByText(/row 12/)).toBeNull();
  expect(screen.getByText(/look at this:/)).toBeTruthy();

  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText(/row 12/).textContent).toBe(pasted);

  fireEvent.click(toggle);
  expect(screen.queryByText(/row 12/)).toBeNull();
});

it("shows a message without pastes as plain text", () => {
  const item = { kind: "user" as const, key: "e6", text: "just\nthis" };
  const { container } = render(<ItemView item={item} answer={vi.fn()} pending={new Set()} />);
  const p = container.querySelector("p")!;
  expect(p.textContent).toBe("just\nthis");
  expect(p.className).toBe("whitespace-pre-wrap select-text");
  expect(screen.queryByRole("button")).toBeNull();
});

it("asks the agent's questions and hands back the answers", () => {
  const answer = vi.fn();
  const input = {
    questions: [
      { question: "Which workflow?", header: "Workflow", options: [{ label: "Stacked PRs" }, { label: "Single PR" }] },
      { question: "Which checks?", multiSelect: true, options: [{ label: "Go" }, { label: "Vitest" }] },
    ],
  };
  const item = { kind: "approval" as const, key: "e4", id: 9, tool: "AskUserQuestion", input, decision: "pending" };
  render(<ItemView item={item} answer={answer} pending={new Set([9])} />);
  const submit = screen.getByRole("button", { name: "Answer" }) as HTMLButtonElement;
  fireEvent.click(screen.getByRole("button", { name: "Stacked PRs" }));
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Go" }));
  fireEvent.change(screen.getAllByPlaceholderText("Other…")[1], { target: { value: "e2e" } });
  fireEvent.click(submit);
  expect(answer).toHaveBeenCalledWith(9, "allow", false, { ...input, answers: { "Which workflow?": "Stacked PRs", "Which checks?": "Go, e2e" } });
});

const twoQuestions = {
  questions: [
    { question: "Which workflow?", options: [{ label: "Stacked PRs" }, { label: "Single PR (Recommended)" }] },
    { question: "Which checks?", multiSelect: true, options: [{ label: "Go" }, { label: "Vitest" }] },
  ],
};

/** A session tab with a message box holding text and the focus, before and after a question arrives. */
function askWhileTyping(text = "") {
  const answer = vi.fn();
  const item = { kind: "approval" as const, key: "e4", id: 9, tool: "AskUserQuestion", input: twoQuestions, decision: "pending" };
  const tab = (decision?: string) => (
    <div data-session-tab>
      {decision && <ItemView item={{ ...item, decision }} answer={answer} pending={new Set([9])} />}
      <textarea aria-label="Message" defaultValue={text} />
    </div>
  );
  const { rerender } = render(tab());
  const box = screen.getByLabelText("Message");
  box.focus();
  rerender(tab("pending"));
  const press = (key: string, init = {}) => fireEvent.keyDown(document.activeElement!, { key, ...init });
  return { answer, box, press, settle: () => rerender(tab("allow")) };
}

const option = (name: string) => screen.getByRole("button", { name });

it("answers questions with the keyboard, from the recommended option, and gives the focus back", () => {
  const { answer, box, press, settle } = askWhileTyping();
  expect(document.activeElement).toBe(option("Single PR (Recommended)"));
  press("Enter", { repeat: true });
  expect(document.activeElement).toBe(option("Single PR (Recommended)"));
  press("Enter");
  expect(document.activeElement).toBe(option("Go"));
  press("2");
  press("1");
  press("Enter");
  expect(answer).toHaveBeenCalledWith(9, "allow", false, {
    ...twoQuestions,
    answers: { "Which workflow?": "Single PR (Recommended)", "Which checks?": "Vitest, Go" },
  });
  settle();
  expect(document.activeElement).toBe(box);
});

it("moves with the arrows into Other, where digits are text and Esc leaves", () => {
  const { answer, press } = askWhileTyping();
  const [other] = screen.getAllByPlaceholderText("Other…");
  press("ArrowUp");
  expect(document.activeElement).toBe(option("Stacked PRs"));
  press("ArrowDown");
  press("ArrowDown");
  expect(document.activeElement).toBe(other);
  press("1");
  expect(option("Stacked PRs").getAttribute("aria-pressed")).toBe("false");
  press("Enter");
  expect(document.activeElement).toBe(other);
  const onWindow = vi.fn();
  window.addEventListener("keydown", onWindow);
  press("Escape");
  window.removeEventListener("keydown", onWindow);
  expect(onWindow).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(option("Single PR (Recommended)"));
  fireEvent.change(other, { target: { value: "Trunk" } });
  other.focus();
  press("Enter");
  press("Enter");
  expect(answer.mock.calls[0][3].answers).toEqual({ "Which workflow?": "Trunk", "Which checks?": "Go" });
});

// jsdom does not paint, so this checks which transcript entries index.css lets the browser skip.
it("never lets the browser skip painting a question, which loses the click on it", () => {
  const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
  const [, skipped] = /([^{}]+)\{\s*content-visibility: auto;/.exec(css)!;
  const item = { kind: "approval" as const, key: "e4", id: 9, tool: "AskUserQuestion", input: twoQuestions, decision: "pending" };
  render(
    <div className="transcript">
      <div>
        <ItemView item={{ kind: "user", key: "e1", text: "go" }} answer={vi.fn()} pending={new Set([9])} />
        <ItemView item={item} answer={vi.fn()} pending={new Set([9])} />
      </div>
    </div>,
  );
  const card = screen.getByRole("form", { name: "Questions from the agent" });
  expect(card.previousElementSibling!.matches(skipped.trim())).toBe(true);
  expect(card.matches(skipped.trim())).toBe(false);
});

it("leaves the focus and the keys to a message being typed", () => {
  const { box, press } = askWhileTyping("half a mess");
  expect(document.activeElement).toBe(box);
  press("1");
  press("Enter");
  expect(option("Stacked PRs").getAttribute("aria-pressed")).toBe("false");
  box.blur();
  press("1");
  expect(option("Stacked PRs").getAttribute("aria-pressed")).toBe("true");
});

it("says how long a turn worked in its largest unit", () => {
  expect([took(400), took(34_000), took(60_000), took(150_000), took(7_200_000)]).toEqual(["1 second", "34 seconds", "1 minute", "3 minutes", "2 hours"]);
});

describe("what labels can copy", () => {
  const view = (item: Item) => <ItemView item={item} answer={vi.fn()} pending={new Set([9])} />;
  const copies = () => [...document.querySelectorAll("[data-copy]")].map(copyText);
  const input = { command: "git add .\ngit push", description: "Push" };
  const tool = (result?: { text: string; isError: boolean }) => ({ kind: "tool", key: "e1", id: "t1", name: "Bash", input, children: [], result }) as Item;

  it("is every line of a command, when it ran and when it waits", () => {
    render(view(tool({ text: "done", isError: false })));
    expect(copies()).toEqual([input.command]);
    cleanup();
    render(view({ kind: "approval", key: "e2", id: 9, tool: "Bash", input, decision: "pending" }));
    expect(copies()).toEqual([input.command]);
  });

  it("is the output of an open tool call, unless it is empty", () => {
    const { rerender } = render(view(tool({ text: "line 1\nline 2", isError: false })));
    fireEvent.click(screen.getByRole("button"));
    expect(copies()).toEqual([input.command, "line 1\nline 2"]);
    rerender(view(tool({ text: "", isError: false })));
    expect(screen.getByText("(no output)")).toBeTruthy();
    expect(copies()).toEqual([input.command]);
  });

  it("is not a tool call without a command", () => {
    render(view({ ...tool(), name: "Read", input: { file_path: "a.ts" } } as Item));
    expect(copies()).toEqual([]);
  });

  it("is the Markdown of an answer and each code block in it, once it is written", async () => {
    const text = "Run **this**:\n\n```sh\nmake test\n```";
    const item = { kind: "text", key: "e3", text, streaming: true } as Item;
    const { rerender } = render(view(item));
    expect(copies()).toEqual([]);
    rerender(view({ ...item, streaming: false } as Item));
    await screen.findByTitle("Copy code");
    expect(copies()).toEqual([text, "make test"]);
  });
});
