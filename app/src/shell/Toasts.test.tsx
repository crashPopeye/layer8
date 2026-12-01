import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { toast, Toasts } from "./Toasts";

it("runs a toast's action and dismisses it", () => {
  render(
    <ClientProvider client={mockClient()}>
      <Toasts />
    </ClientProvider>,
  );
  const run = vi.fn();
  act(() => toast("success", "Archived task:eng-482", { label: "Undo", run }));

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));

  expect(run).toHaveBeenCalledOnce();
  expect(screen.queryByText("Archived task:eng-482")).toBeNull();
});
