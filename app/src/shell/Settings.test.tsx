import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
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
