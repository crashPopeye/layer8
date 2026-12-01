import { GitBranch, Play, Plus, Square, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { newSession, openSession } from "@/dock/Dock";
import { arm, useArmed, type Armed } from "@/lib/armed";
import { useFocus } from "@/lib/focus";
import { useClient, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { prOf } from "@/panels/pr/model";
import { armedRows, stepRows, stepSessions, type Mark, type Step, type StepRow, type WorkflowField } from "./steps";
import type { TreeItem } from "./tree";

export const dots: Record<string, string> = {
  active: "bg-primary",
  running: "bg-primary shadow-[0_0_0_3px] shadow-primary/20",
  waiting: "bg-wait",
  queued: "border border-wait bg-transparent",
  starting: "bg-primary",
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

/** One session of the task: status, title, harness, model and cost. */
export function SessionRow({ addr, task }: { addr: Addr; task: Addr }) {
  const { node } = useNode(addr, 0);
  const focus = useFocus();
  const f = node?.fields ?? {};
  return (
    <button
      onClick={() => openSession(addr, task)}
      className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted", focus === addr && "bg-muted")}
    >
      <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", dots[String(f.status ?? "")])} />
      <span className="truncate">{node?.title ?? addr}</span>
      <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
        {[f.harness, f.model, money(f.costUsd)].filter(Boolean).join(" · ")}
      </span>
    </button>
  );
}

function SessionTag({ addr }: { addr: Addr }) {
  const cost = useNode(addr, 0).node?.fields?.costUsd;
  return <>{[addr.slice("session:".length), money(cost)].filter(Boolean).join(" ")}</>;
}

function StepLine({ row, task }: { row: StepRow; task: Addr }) {
  const [glyph, tone] = marks[row.mark];
  const { session } = row;
  return (
    <button
      disabled={!session}
      onClick={() => session && openSession(session, task)}
      title={row.fanout?.errors.join("\n") || undefined}
      className="flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-left enabled:hover:bg-muted"
    >
      <span className={cn("w-3 shrink-0 text-center", tone)}>{glyph}</span>
      <span className="truncate">{row.name}</span>
      <span className="truncate font-mono text-[11px] text-muted-foreground">{[row.skill, row.model].filter(Boolean).join(" · ")}</span>
      <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
        {row.fanout ? <span className={cn(row.fanout.errors.length > 0 && "text-bad")}>{`${row.fanout.done}/${row.fanout.total}`}</span> : session && <SessionTag addr={session} />}
      </span>
    </button>
  );
}

function AutopilotSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Button
      variant={on ? "secondary" : "ghost"}
      size="icon-xs"
      aria-pressed={on}
      title="Autopilot: start each step as soon as the previous one finishes"
      onClick={onToggle}
    >
      <Play />
    </Button>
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

/** The focused task: its branch and PR, its workflow run step by step with each step's session, and its other sessions. */
export function TaskCard({ item }: { item: TreeItem }) {
  const client = useClient();
  const task = item.addr;
  const { node } = useNode(task, 0);
  const workflows = useNode("app").node?.children.filter((c) => c.kind === "workflow" && c.status !== "invalid") ?? [];
  const armed = useArmed(task);
  const [error, setError] = useState<string | null>(null);

  const f = node?.fields ?? {};
  const wf = f.workflow as WorkflowField | undefined;
  const pr = prOf(node);
  const can = (action: string) => node?.actions.some((a) => a.name === action) ?? false;
  const run = async (action: string, args?: unknown) => {
    const [r] = await client.doOps([{ target: task, action, args }]);
    setError(r.ok ? null : (r.message ?? `${action} failed`));
  };
  const fromSteps = wf ? stepSessions(wf, task) : new Set<Addr>();
  const others = item.sessions.filter((s) => !fromSteps.has(s.addr));

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 px-1.5">
        <span className="truncate font-medium">{item.title}</span>
        {pr && (
          <button className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground" title={`Open ${pr.url}`} onClick={() => openUrl(pr.url)}>
            #{pr.number}
          </button>
        )}
      </div>
      {typeof f.branch === "string" && (
        <div className="flex items-center gap-1 px-1.5 font-mono text-[11px] text-muted-foreground">
          <GitBranch className="size-3" />
          <span className="truncate">{f.branch}</span>
        </div>
      )}

      {armed ? (
        <ArmedWorkflow task={task} armed={armed} />
      ) : (
        wf && (
          <>
            <div className="flex items-center gap-1 px-2">
              <span className="flex-1 truncate">
                ⟳ {wf.name} <span className="text-[11px] text-muted-foreground">{wf.status}</span>
              </span>
              {can("set-autopilot") && <AutopilotSwitch on={wf.autopilot} onToggle={() => run("set-autopilot", { autopilot: !wf.autopilot })} />}
              {can("next-step") && (
                <Button size="xs" onClick={() => run("next-step")}>
                  Next ▸
                </Button>
              )}
              {can("stop-workflow") && (
                <Button variant="ghost" size="icon-xs" title="Stop the workflow" onClick={() => run("stop-workflow")}>
                  <Square />
                </Button>
              )}
            </div>
            {stepRows(wf, task).map((r) => (
              <StepLine key={r.name} row={r} task={task} />
            ))}
          </>
        )
      )}
      {!armed && can("run-workflow") && (
        <Select
          aria-label="Run a workflow"
          className="mx-1.5 h-7 w-auto px-2 text-[12px]"
          value=""
          placeholder="Run a workflow…"
          options={workflows.map((w) => w.title)}
          onValueChange={(workflow) => {
            arm(task, { workflow, autopilot: false });
            newSession();
          }}
        />
      )}
      {error && (
        <p className="truncate px-2 text-[12px] text-bad" title={error}>
          {error}
        </p>
      )}

      <div className="mt-1 flex items-center gap-1 px-1.5 text-[11px] text-muted-foreground">
        <span className="flex-1">{wf ? "Other sessions" : "Sessions"}</span>
        {item.status !== "archived" && (
          <Button variant="ghost" size="icon-xs" title="New session (⌘T)" onClick={() => newSession()}>
            <Plus />
          </Button>
        )}
      </div>
      {others.map((s) => (
        <SessionRow key={s.addr} addr={s.addr} task={task} />
      ))}
      {others.length === 0 && <p className="px-2 text-muted-foreground">{wf ? "None." : "No sessions yet."}</p>}
    </div>
  );
}
