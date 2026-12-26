import { useEffect } from "react";
import { closeActive, Dock, focusPanel, newDraft, newSession, newTerminal, reopenTab, toggleTerminal } from "@/dock/Dock";
import { newSubtask, newTask, openTaskFolder } from "@/lib/commands";
import { quickProject } from "@/panels/tasks/tree";
import { match, shortcuts, useKeys } from "@/lib/keymap";
import { registerCommand } from "@/lib/palette";
import { useClient } from "@/lib/react";
import { useCtrlBracketEscape } from "@/lib/escape";
import { useVimKeys } from "@/lib/nav";
import { useTurnSound } from "@/lib/sound";
import { useThemeSync } from "@/lib/theme";
import { useUnreadTracker } from "@/lib/unread";
import { applyUi } from "@/lib/ui";
import { usePluginHost } from "@/plugins/host";
import { Sidebar } from "@/shell/Areas";
import { Footer } from "@/shell/Footer";
import { Labels } from "@/shell/Labels";
import { Palette, togglePalette } from "@/shell/Palette";
import { SettingsDialog, setSettingsOpen } from "@/shell/Settings";
import { RemoveTaskDialog } from "@/shell/RemoveTask";
import { Toasts } from "@/shell/Toasts";
import { TopBar } from "@/shell/TopBar";
import { UpdatePrompt } from "@/shell/UpdatePrompt";

/** The main window: title bar, tasks sidebar, workspace of center tabs and right panels, status bar, ⌘K palette and notifications. */
export function App() {
  const client = useClient();
  useThemeSync();
  usePluginHost();
  useTurnSound();
  useVimKeys();
  useCtrlBracketEscape();
  useUnreadTracker();
  const keys = useKeys();
  useEffect(() => client.subscribe((e) => e.type === "ui" && applyUi(e.data, client)), [client]);
  useEffect(() => {
    const run: Record<string, () => void> = {
      palette: togglePalette,
      "new-task": () => newTask(client),
      "new-subtask": newSubtask,
      "quick-session": () => newDraft(quickProject),
      "new-session": newSession,
      settings: () => setSettingsOpen(true),
      "new-terminal": newTerminal,
      "toggle-terminal": () => toggleTerminal(),
      "open-task-folder": () => openTaskFolder(client),
      "close-tab": closeActive,
      "reopen-tab": reopenTab,
      ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`tab-${n}`, () => focusPanel(n)])),
    };
    const onKey = (e: KeyboardEvent) => {
      const id = match(keys, e);
      // The labels take their own key, and only while they are on.
      if (!id || !run[id]) return;
      e.preventDefault();
      run[id]();
    };
    const off = shortcuts.filter((s) => run[s.id] && s.id !== "palette" && !s.id.startsWith("tab-")).map((s) => registerCommand({ id: s.id, title: s.title, group: "Window", key: keys[s.id], run: run[s.id] }));
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      off.forEach((o) => o());
    };
  }, [client, keys]);
  return (
    <div className="flex h-full flex-col">
      {/* First, so its key listener runs before those of everything below. */}
      <Labels />
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1">
          <Dock />
        </main>
      </div>
      <Footer />
      <Palette />
      <SettingsDialog />
      <RemoveTaskDialog />
      <Toasts />
      <UpdatePrompt />
    </div>
  );
}
