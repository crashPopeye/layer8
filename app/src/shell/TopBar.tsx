import { isTauri } from "@tauri-apps/api/core";
import { ArrowUpCircle, PanelLeft, PanelRight, Search, Settings } from "lucide-react";
import { ShortcutPills } from "@/components/shortcuts";
import { Button } from "@/components/ui/button";
import { Strip } from "@/dock/Dock";
import { taskOf, useFocus } from "@/lib/focus";
import { showUpdate, useUpdate } from "@/lib/updater";
import { cn } from "@/lib/utils";
import { setChrome, useChrome } from "./chrome";
import { togglePalette } from "./Palette";
import { setSettingsOpen } from "./Settings";

/** A pill announcing an available update; it opens the changelog and install dialog. */
function UpdateAvailable() {
  const { update } = useUpdate();
  if (!update) return null;
  return (
    <Button size="sm" className="h-7" title={`See what's new in layer8 ${update.version}`} onClick={showUpdate}>
      <ArrowUpCircle />
      Update to {update.version}
    </Button>
  );
}

/** The window's title bar: area toggles, the tab strip, the focused session's and task's shortcuts, an available update, ⌘K and settings; empty room drags the window. */
export function TopBar() {
  const focus = useFocus();
  const task = taskOf(focus);
  const chrome = useChrome();
  return (
    <header
      data-tauri-drag-region
      className={cn("flex h-[42px] shrink-0 items-center gap-2 border-b pr-3", isTauri() ? "pl-[84px]" : "pl-3")}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-pressed={chrome.sidebar}
        title={chrome.sidebar ? "Hide the sidebar" : "Show the sidebar"}
        onClick={() => setChrome({ sidebar: !chrome.sidebar })}
      >
        <PanelLeft />
      </Button>
      <Strip />
      <div data-tauri-drag-region className="min-w-6 flex-1 self-stretch" />
      {focus.startsWith("session:") && <ShortcutPills key={focus} addr={focus} />}
      {task && <ShortcutPills key={task} addr={task} fallback={task.split("/")[0]} />}
      <UpdateAvailable />
      <Button variant="outline" size="sm" className="h-7 text-muted-foreground" title="Command palette" onClick={togglePalette}>
        <Search />
        <kbd className="font-mono text-[11px]">⌘K</kbd>
      </Button>
      <Button variant="ghost" size="icon-sm" title="Settings" onClick={() => setSettingsOpen(true)}>
        <Settings />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-pressed={chrome.inspector}
        title={chrome.inspector ? "Hide the right panels" : "Show the right panels"}
        onClick={() => setChrome({ inspector: !chrome.inspector })}
      >
        <PanelRight />
      </Button>
    </header>
  );
}
