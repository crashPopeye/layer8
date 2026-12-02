import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ActionForm } from "./action-form";

const open = {
  name: "open",
  help: "Open the worktree",
  args: {
    type: "object",
    required: ["target"],
    properties: { target: { enum: ["terminal", "editor"] }, note: { type: "string" } },
  },
};

it("renders a field per schema property and submits typed args", async () => {
  const submit = vi.fn(async () => null);
  render(<ActionForm action={open} onSubmit={submit} />);

  fireEvent.click(screen.getByRole("button", { name: "Open worktree in…" }));
  expect(await screen.findByText("target is required")).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();

  fireEvent.keyDown(screen.getByRole("button", { name: "target" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "editor" }));
  fireEvent.click(screen.getByRole("button", { name: "Open worktree in…" }));
  await waitFor(() => expect(submit).toHaveBeenCalledWith({ target: "editor" }));
});

it("shows the daemon's refusal under the form", async () => {
  render(<ActionForm action={{ name: "done", help: "" }} onSubmit={async () => "not available right now"} />);
  fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
  expect(await screen.findByText("not available right now")).toBeTruthy();
});
