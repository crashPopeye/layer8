import {
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { toast } from "@/shell/Toasts";
import { stageChoices, type StageChoice } from "./tree";

/** The user's ordered task statuses from ui:settings, undefined until they are read. */
export function useStages(): string[] | undefined {
  return (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.stages;
}

function useSetStage(addr: Addr) {
  const client = useClient();
  return (stage: string) =>
    client.doOps([{ target: addr, action: "set-stage", args: { stage } }]).then(([r]) => !r.ok && toast("error", r.message ?? "set-stage failed"));
}

const label = (c: StageChoice) => (c.offList ? `${c.value} (not in list)` : c.value);

const chip = "shrink-0 rounded border px-1.5 text-[11px] leading-4";

/** A task's status as a small chip, muted when the user's list no longer holds it; nothing when it has none. */
export function StageChip({ stage, known }: { stage?: string; known: boolean }) {
  if (!stage) return null;
  return (
    <span className={cn(chip, !known && "border-dashed text-muted-foreground")} title={known ? undefined : "not in list"}>
      {stage}
    </span>
  );
}

/** The task's status as a chip that opens the list to pick another or clear it. */
export function StageMenu({ addr, stage, choices }: { addr: Addr; stage?: string; choices: string[] }) {
  const set = useSetStage(addr);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label="Status" className={cn(chip, "hover:bg-muted", (!stage || !choices.includes(stage)) && "border-dashed text-muted-foreground")}>
          {stage || "No status"}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={stage ?? ""} onValueChange={set}>
          {stageChoices(stage, choices).map((c) => (
            <DropdownMenuRadioItem key={c.value} value={c.value} className={cn(c.offList && "text-muted-foreground")}>
              {label(c)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!stage} onSelect={() => set("")}>
          Clear
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The "Status" submenu of a task's right-click menu. */
export function StageSubmenu({ addr, stage, choices }: { addr: Addr; stage?: string; choices: string[] }) {
  const set = useSetStage(addr);
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>Status</ContextMenuSubTrigger>
      <ContextMenuSubContent>
        <ContextMenuRadioGroup value={stage ?? ""} onValueChange={set}>
          {stageChoices(stage, choices).map((c) => (
            <ContextMenuRadioItem key={c.value} value={c.value} className={cn(c.offList && "text-muted-foreground")}>
              {label(c)}
            </ContextMenuRadioItem>
          ))}
        </ContextMenuRadioGroup>
        <ContextMenuSeparator />
        <ContextMenuItem disabled={!stage} onSelect={() => set("")}>
          Clear
        </ContextMenuItem>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}
