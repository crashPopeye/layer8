import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { SettingsDialog, setSettingsOpen } from "./Settings";

afterEach(() => {
  cleanup();
  setSettingsOpen(false, "Appearance");
});

it("opens on the section it is asked for", async () => {
  render(
    <ClientProvider client={mockClient()}>
      <SettingsDialog />
    </ClientProvider>,
  );
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  expect(await screen.findByText("Command palette")).toBeTruthy();
});

it("turns the vim-style keys off", async () => {
  const client = mockClient();
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <SettingsDialog />
    </ClientProvider>,
  );
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  const box = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Vim-style keys" });
  await waitFor(() => expect(box.checked).toBe(true));
  fireEvent.click(box);
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:settings", action: "set-vim-keys", args: { on: false } }]);
  await waitFor(() => expect(box.checked).toBe(false));
});

it("turns vim mode in the message box on", async () => {
  const client = mockClient();
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <SettingsDialog />
    </ClientProvider>,
  );
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  const box = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Vim mode in the message box" });
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:settings", action: "set-vim-editor", args: { on: true } }]);
  await waitFor(() => expect(box.checked).toBe(true));
});
