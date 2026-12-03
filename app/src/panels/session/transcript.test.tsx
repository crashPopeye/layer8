import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ItemView } from "./transcript";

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
