import { isTauri } from "@tauri-apps/api/core";
import { PanelLeft, PanelRight, Search, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { taskOf, useFocus } from "@/lib/focus";
import { useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { setChrome, useChrome } from "./chrome";
import { togglePalette } from "./Palette";
import { setSettingsOpen } from "./Settings";
import { WorkflowControl } from "./Workflow";

/** The task's `link` field, set with the task's set-link action. */
interface Link {
  url: string;
  label: string;
}

/** The focused task's title, and the link of the task or of its root task as a pill that opens it. */
function TaskTitle({ addr }: { addr: Addr }) {
  const node = useNode(addr, 0).node;
  const own = node?.fields?.link as Link | null | undefined;
  const root = useNode(addr.split("/")[0], 0).node?.fields?.link as Link | null | undefined;
  const link = own ?? root;
  return (
    <>
      <span className="min-w-0 truncate font-semibold" title={addr}>
        {node?.title ?? addr}
      </span>
      {link && (
        <button
          className="max-w-48 shrink-0 truncate rounded-full border px-2 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          title={`Open ${link.url}`}
          onClick={() => openUrl(link.url)}
        >
          {link.label}
        </button>
      )}
    </>
  );
}

/** The window's title bar: area toggles, the focused task with its link, workflow control, ⌘K and settings; empty room drags the window. */
export function TopBar() {
  const task = taskOf(useFocus());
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
      {task && <TaskTitle key={task} addr={task} />}
      <div data-tauri-drag-region className="flex-1 self-stretch" />
      <WorkflowControl />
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
        title={chrome.inspector ? "Hide the inspector" : "Show the inspector"}
        onClick={() => setChrome({ inspector: !chrome.inspector })}
      >
        <PanelRight />
      </Button>
    </header>
  );
}
