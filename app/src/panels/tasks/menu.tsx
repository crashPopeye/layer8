import { FolderGit2, type LucideIcon, Plus, Search, Workflow } from "lucide-react";
import type { ComponentProps } from "react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { openPanel } from "@/dock/Dock";
import { pinnable, usePins } from "@/dock/pins";
import { usePanels } from "@/dock/registry";
import { newTask } from "@/lib/commands";
import { useKeys } from "@/lib/keymap";
import { useClient } from "@/lib/react";
import { togglePalette } from "@/shell/Palette";

/** The entries above the task tree: projects, search, workflows, a new task and the panels the user pinned. */
export function SidebarMenu() {
  const client = useClient();
  const keys = useKeys();
  const panels = usePanels();
  const { pins, pin } = usePins();
  const pinned = pins.filter(pinnable).flatMap((id) => panels.find((p) => p.id === id) ?? []);
  return (
    <nav aria-label="Menu" className="grid max-h-1/2 shrink-0 grid-cols-1 gap-px overflow-y-auto border-b p-2">
      <Entry label="Projects" icon={FolderGit2} onClick={() => openPanel("projects")} />
      <Entry label="Search" icon={Search} onClick={togglePalette} hint={keys.palette} />
      <Entry label="Workflows" icon={Workflow} onClick={() => openPanel("workflows")} />
      <Entry label="New task" icon={Plus} onClick={() => newTask(client)} hint={keys["new-task"]} />
      {pinned.map(({ id, title, icon }) => (
        <ContextMenu key={id}>
          <ContextMenuTrigger asChild>
            <Entry label={title} icon={icon} onClick={() => openPanel(id)} />
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onSelect={() => pin(id, false)}>Unpin from sidebar</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ))}
    </nav>
  );
}

/** A menu entry: icon, label and key hint. */
function Entry({ label, icon: Icon, hint, ...rest }: { label: string; icon: LucideIcon; hint?: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-muted-foreground hover:bg-muted hover:text-foreground"
      {...rest}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {hint && <kbd className="font-mono text-[11px]">{hint}</kbd>}
    </button>
  );
}
