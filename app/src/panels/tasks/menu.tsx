import { FolderGit2, Keyboard, type LucideIcon, Plus, Search, Workflow } from "lucide-react";
import { openPanel } from "@/dock/Dock";
import { newTask } from "@/lib/commands";
import { useKeys } from "@/lib/keymap";
import { useClient } from "@/lib/react";
import { togglePalette } from "@/shell/Palette";
import { setSettingsOpen } from "@/shell/Settings";

/** The fixed entries above the task tree: projects, shortcuts, workflows, omnisearch and a new task. */
export function SidebarMenu() {
  const client = useClient();
  const keys = useKeys();
  const entries: { label: string; icon: LucideIcon; run: () => void; hint?: string }[] = [
    { label: "Projects", icon: FolderGit2, run: () => openPanel("projects") },
    { label: "Search shortcuts", icon: Keyboard, run: () => setSettingsOpen(true, "Keyboard shortcuts") },
    { label: "Workflows", icon: Workflow, run: () => openPanel("workflows") },
    { label: "Omnisearch", icon: Search, run: togglePalette, hint: keys.palette },
    { label: "New task", icon: Plus, run: () => newTask(client), hint: keys["new-task"] },
  ];
  return (
    <nav aria-label="Menu" className="grid shrink-0 gap-px border-b p-2">
      {entries.map(({ label, icon: Icon, run, hint }) => (
        <button
          key={label}
          type="button"
          onClick={run}
          className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Icon className="size-3.5" />
          <span className="flex-1">{label}</span>
          {hint && <kbd className="font-mono text-[11px]">{hint}</kbd>}
        </button>
      ))}
    </nav>
  );
}
