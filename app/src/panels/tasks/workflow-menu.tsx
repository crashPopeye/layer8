import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openPanel } from "@/dock/Dock";
import { arm, useArmed } from "@/lib/armed";
import { useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import type { Step } from "./steps";

const entry = "h-auto items-start py-1.5 whitespace-normal";

function WorkflowItem({ name }: { name: string }) {
  const f = useNode(`workflow:${name}`, 0).node?.fields ?? {};
  const steps = ((f.steps ?? []) as Step[]).map((s) => s.name).join(" → ");
  return (
    <DropdownMenuRadioItem value={name} className={entry}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">{name}</span>
        {typeof f.description === "string" && f.description && <span className="text-[12px] text-muted-foreground">{f.description}</span>}
        {steps && <span className="font-mono text-[11px] text-muted-foreground">{steps}</span>}
      </span>
    </DropdownMenuRadioItem>
  );
}

/** The workflow picker: lists the app's workflows with their description and steps, and arms the picked one on task with an Autopilot toggle. */
export function WorkflowMenu({ task, children, onPick }: { task: Addr; children: ReactNode; onPick?: () => void }) {
  const armed = useArmed(task);
  const workflows = useNode("app").node?.children.filter((c) => c.kind === "workflow" && c.status !== "invalid") ?? [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuLabel>Workflow</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={armed?.workflow ?? ""}
          onValueChange={(workflow) => {
            arm(task, workflow ? { workflow, autopilot: armed?.autopilot ?? false } : null);
            if (workflow) onPick?.();
          }}
        >
          <DropdownMenuRadioItem value="" className={entry}>
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">None</span>
              <span className="text-[12px] text-muted-foreground">A plain session</span>
            </span>
          </DropdownMenuRadioItem>
          {workflows.map((w) => (
            <WorkflowItem key={w.addr} name={w.title} />
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={armed?.autopilot ?? false}
          disabled={!armed}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={(autopilot) => armed && arm(task, { ...armed, autopilot })}
        >
          Autopilot <span className="text-muted-foreground">· start each step when the last ends</span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openPanel("workflows")}>Edit workflows…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
