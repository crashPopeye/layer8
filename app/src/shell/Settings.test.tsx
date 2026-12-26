import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCtrlBracketEscape } from "@/lib/escape";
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

it("turns the labels on and names their key", async () => {
  const client = mockClient([], { keys: { labels: "⌘⇧L" } });
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <SettingsDialog />
    </ClientProvider>,
  );
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  const box = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Labels" });
  expect(box.checked).toBe(false);
  expect(await screen.findByText(/⌘⇧L anywhere/)).toBeTruthy();
  fireEvent.click(box);
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:settings", action: "set-label-mode", args: { on: true } }]);
  await waitFor(() => expect(box.checked).toBe(true));
});

it("records ⌃[ as a shortcut instead of taking it as Escape", async () => {
  const client = mockClient();
  const doOps = vi.spyOn(client, "doOps");
  const Keys = () => {
    useCtrlBracketEscape();
    return null;
  };
  render(
    <ClientProvider client={client}>
      <Keys />
      <SettingsDialog />
    </ClientProvider>,
  );
  act(() => setSettingsOpen(true, "Keyboard shortcuts"));
  const button = await screen.findByRole("button", { name: "⌘N" });
  // Like WebKit, and so the desktop app, fireEvent does not focus a button on click.
  fireEvent.click(button);
  fireEvent.keyDown(document.activeElement!, { key: "[", ctrlKey: true });
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:settings", action: "bind", args: { command: "new-task", key: "⌃[" } }]);
});
