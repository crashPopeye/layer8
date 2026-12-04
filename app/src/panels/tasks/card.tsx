import { ChevronDown, ChevronRight, GitBranch, Plus, Square, X } from "lucide-react";
import { useState } from "react";
import { AutopilotSwitch } from "@/components/autopilot-switch";
import { ShortcutPills } from "@/components/shortcuts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { newSession, openSession, openTask } from "@/dock/Dock";
import { arm, useArmed, type Armed } from "@/lib/armed";
import { usePending } from "@/lib/pending";
import { useClient, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { prOf } from "@/panels/pr/model";
import { armedRows, stepRows, type FanoutTask, type Mark, type Step, type StepRow, type WorkflowField } from "./steps";
import { StageChip, StageMenu, useStages } from "./stage";
import { stageEnum, type TreeItem } from "./tree";
import { WorkflowMenu } from "./workflow-menu";

export const dots: Record<string, string> = {
  active: "bg-primary",
  running: "bg-primary dot-running",
  unread: "dot-unread",
  waiting: "bg-wait",
  queued: "border border-wait bg-transparent",
  starting: "bg-primary dot-running",
  idle: "bg-muted-foreground",
  failed: "bg-bad",
  done: "bg-ok",
  archived: "border border-muted-foreground bg-transparent",
};

const marks: Record<Mark, [string, string]> = {
  done: ["✓", "text-ok"],
  running: ["●", "text-primary"],
  waiting: ["◐", "text-wait"],
  next: ["○", "text-muted-foreground"],
  failed: ["✕", "text-bad"],
  stopped: ["■", "text-muted-foreground"],
};

const money = (cost: unknown) => (Number(cost) > 0 ? `$${Number(cost).toFixed(2)}` : "");

function SessionTag({ addr }: { addr: Addr }) {
  const cost = useNode(addr, 0).node?.fields?.costUsd;
  return <>{[addr.slice("session:".length), money(cost)].filter(Boolean).join(" ")}</>;
}

const rowClass = "flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-left enabled:hover:bg-muted";

/** A step of the run; a fan-out step toggles the list of the tasks it runs on. */
function StepLine({ row, task, subtasks = [] }: { row: StepRow; task: Addr; subtasks?: TreeItem[] }) {
  const [open, setOpen] = useState(false);
  const [glyph, tone] = marks[row.mark];
  const { session, fanout } = row;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <button
        disabled={!session && !fanout}
        aria-expanded={fanout ? open : undefined}
        onClick={() => (fanout ? setOpen(!open) : session && openSession(session, task))}
        title={fanout?.errors.join("\n") || undefined}
        className={rowClass}
      >
        <span className={cn("w-3 shrink-0 text-center", tone)}>{glyph}</span>
        <span className="truncate">{row.name}</span>
        <span className="truncate font-mono text-[11px] text-muted-foreground">{[row.skill, row.model].filter(Boolean).join(" · ")}</span>
        <span className="ml-auto flex shrink-0 items-center gap-0.5 font-mono text-[11px] text-muted-foreground">
          {fanout ? (
            <>
              <Chevron className="size-3" />
              <span className={cn(fanout.errors.length > 0 && "text-bad")}>{`${fanout.done}/${fanout.total}`}</span>
            </>
          ) : (
            session && <SessionTag addr={session} />
          )}
        </span>
      </button>
      {fanout && open && <FanoutTasks tasks={fanout.tasks} subtasks={subtasks} />}
    </>
  );
}

/** The tasks a fan-out step runs on; each opens its step session, or the task when it has none. */
function FanoutTasks({ tasks, subtasks }: { tasks: FanoutTask[]; subtasks: TreeItem[] }) {
  return tasks.map((t) => {
    const [glyph, tone] = marks[t.mark];
    const title = subtasks.find((s) => s.addr === t.addr)?.title ?? t.addr.split("/").pop();
    return (
      <button
        key={t.addr}
        onClick={() => (t.session ? openSession(t.session, t.addr) : openTask(t.addr))}
        title={t.error || undefined}
        className={cn(rowClass, "pl-7", t.mark === "failed" && "text-bad")}
      >
        <span className={cn("w-3 shrink-0 text-center", tone)}>{glyph}</span>
        <span className="truncate">{title}</span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">{t.session && <SessionTag addr={t.session} />}</span>
      </button>
    );
  });
}

/** An input holding the task's title: Enter renames it when changed, Escape or blur cancels. */
export function TitleInput({
  title,
  onRename,
  onClose,
  className,
  label = "Task title",
}: {
  title: string;
  onRename: (title: string) => void;
  onClose: () => void;
  className?: string;
  label?: string;
}) {
  const [draft, setDraft] = useState(title);
  return (
    <Input
      autoFocus
      onFocus={(e) => e.target.select()}
      aria-label={label}
      className={cn("h-6 min-w-0 flex-1 px-1.5 font-medium", className)}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key !== "Enter") return;
        const next = draft.trim();
        if (next && next !== title) onRename(next);
        onClose();
      }}
    />
  );
}

/** The task's title; double-click to edit it. */
function Title({ title, canRename, onRename }: { title: string; canRename: boolean; onRename: (title: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <TitleInput title={title} onRename={onRename} onClose={() => setEditing(false)} />;
  return (
    <span className="truncate font-medium" title={canRename ? "Double-click to rename" : undefined} onDoubleClick={() => canRename && setEditing(true)}>
      {title}
    </span>
  );
}

function ArmedWorkflow({ task, armed }: { task: Addr; armed: Armed }) {
  const steps = (useNode(`workflow:${armed.workflow}`, 0).node?.fields?.steps ?? []) as Step[];
  return (
    <>
      <div className="flex items-center gap-1 px-2">
        <span className="flex-1 truncate">⟳ {armed.workflow}</span>
        <AutopilotSwitch on={armed.autopilot} onToggle={() => arm(task, { ...armed, autopilot: !armed.autopilot })} />
        <Button variant="ghost" size="icon-xs" title="Don't run this workflow" onClick={() => arm(task, null)}>
          <X />
        </Button>
      </div>
      {armedRows(steps).map((r) => (
        <StepLine key={r.name} row={r} task={task} />
      ))}
      <p className="px-2 text-[11px] text-muted-foreground">Starts with your next message.</p>
    </>
  );
}

/** The focused task: its branch and PR, and its workflow run step by step with each step's session. */
export function TaskCard({ item }: { item: TreeItem }) {
  const client = useClient();
  const task = item.addr;
  const { node } = useNode(task, 0);
  const armed = useArmed(task);
  const pending = usePending(task);
  const stages = useStages();
  const [error, setError] = useState<string | null>(null);

  const f = node?.fields ?? {};
  const wf = f.workflow as WorkflowField | undefined;
  const pr = prOf(node);
  const can = (action: string) => node?.actions.some((a) => a.name === action) ?? false;
  const setStage = node?.actions.find((a) => a.name === "set-stage");
  const run = async (action: string, args?: unknown) => {
    const [r] = await client.doOps([{ target: task, action, args }]);
    setError(r.ok ? null : (r.message ?? `${action} failed`));
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 px-1.5">
        <Title title={item.title} canRename={can("rename")} onRename={(title) => run("rename", { title })} />
        {setStage ? (
          <StageMenu addr={task} stage={item.stage} choices={stages ?? stageEnum(setStage)} />
        ) : (
          <StageChip stage={item.stage} known={!stages || stages.includes(item.stage ?? "")} />
        )}
        {pr && (
          <button className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground" title={`Open ${pr.url}`} onClick={() => openUrl(pr.url)}>
            #{pr.number}
          </button>
        )}
        {item.status !== "archived" && (
          <Button variant="ghost" size="icon-xs" title="New session (⌘T)" className="ml-auto" onClick={() => newSession()}>
            <Plus />
          </Button>
        )}
      </div>
      {typeof f.branch === "string" && (
        <div className="flex items-center gap-1 px-1.5 font-mono text-[11px] text-muted-foreground">
          <GitBranch className="size-3" />
          <span className="truncate">{f.branch}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-1 px-1.5 empty:hidden">
        <ShortcutPills addr={task} />
      </div>

      {armed ? (
        <ArmedWorkflow task={task} armed={armed} />
      ) : (
        wf && (
          <>
            <div className="flex items-center gap-1 px-2">
              <span className="flex-1 truncate">
                ⟳ {wf.name} <span className="text-[11px] text-muted-foreground">{wf.status}</span>
              </span>
              {can("set-autopilot") && <AutopilotSwitch on={wf.autopilot} disabled={!!pending} onToggle={() => run("set-autopilot", { autopilot: !wf.autopilot })} />}
              {can("next-step") && (
                <Button size="xs" disabled={!!pending} onClick={() => run("next-step")}>
                  {pending === "next-step" ? <Spinner className="text-current" /> : "Next ▸"}
                </Button>
              )}
              {can("stop-workflow") && (
                <Button variant="ghost" size="icon-xs" title="Stop the workflow" disabled={!!pending} onClick={() => run("stop-workflow")}>
                  {pending === "stop-workflow" ? <Spinner /> : <Square />}
                </Button>
              )}
            </div>
            {stepRows(wf, task).map((r) => (
              <StepLine key={r.name} row={r} task={task} subtasks={item.children} />
            ))}
          </>
        )
      )}
      {!armed && can("run-workflow") && (
        <WorkflowMenu task={task} onPick={() => newSession()}>
          <Button variant="outline" size="xs" aria-label="Run a workflow" className="mx-1.5 justify-start font-normal text-muted-foreground">
            ⟳ Run a workflow…
          </Button>
        </WorkflowMenu>
      )}
      {error && (
        <p className="truncate px-2 text-[12px] text-bad" title={error}>
          {error}
        </p>
      )}

    </div>
  );
}
