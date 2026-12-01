/**
 * The built-in status bar segments, registered on import. Their ids are saved in users' ui.json,
 * so they are a stable contract: never rename one.
 */
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { GitBranch } from "lucide-react";
import { useEffect, useState } from "react";
import { taskOf, useFocus } from "@/lib/focus";
import { useKeys } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Node } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { PR } from "@/panels/pr/model";
import { sessionCounts } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";
import type { WorkflowField } from "@/panels/tasks/steps";
import { UsageMonitor } from "../UsageMonitor";
import { registerSegment } from "./registry";

/** A task's git counts as `↑2 ↓1 ●3`, or null when all are zero. */
export function gitText(git?: { ahead?: number; behind?: number; changed?: number } | null): string | null {
  const parts = [
    git?.ahead && `↑${git.ahead}`,
    git?.behind && `↓${git.behind}`,
    git?.changed && `●${git.changed}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

/** A pull request in a few words, like `#48 open · checks pending · 2 threads`. */
export function prText(pr: Pick<PR, "number" | "state" | "draft" | "checksState" | "unresolvedThreads">): string {
  const state = pr.state === "open" && pr.draft ? "draft" : pr.state;
  return [
    `#${pr.number} ${state}`,
    pr.state === "open" && pr.checksState && `checks ${pr.checksState}`,
    pr.state === "open" && pr.unresolvedThreads > 0 && `${pr.unresolvedThreads} thread${pr.unresolvedThreads > 1 ? "s" : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The focused task's node, or null when no task is focused. */
export function useFocusedTask(): Node | null {
  const task = taskOf(useFocus());
  const { node } = useNode(task ?? "app", 0);
  return task ? node : null;
}

const hints = [
  ["palette", "everything"],
  ["new-task", "new task"],
  ["new-subtask", "sub-task"],
  ["new-session", "new session"],
  ["settings", "settings"],
];

function Hints() {
  const keys = useKeys();
  const shortcuts = [...hints.map(([id, what]) => [keys[id], what]), ["A/D", "allow · deny"]];
  return shortcuts.map(([key, what]) => (
    <span key={what} className="shrink-0">
      <kbd className="rounded border border-b-2 px-1 font-mono">{key}</kbd> {what}
    </span>
  ));
}

function Sessions() {
  const { running, waiting, queued } = sessionCounts(useTree().tree);
  return (
    <span className={cn(waiting > 0 && "text-wait")}>
      {running} running · {waiting} waiting · {queued} queued
    </span>
  );
}

function Connection() {
  const client = useClient();
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-1.5 rounded-full", client.mode === "daemon" ? "bg-ok" : "bg-wait")} />
      {client.mode === "daemon" ? `layer8d ${client.label}` : "mock mode: no daemon"}
    </span>
  );
}

function Task() {
  const task = useFocusedTask();
  return task && <span className="truncate">{task.title}</span>;
}

function Branch() {
  const fields = useFocusedTask()?.fields;
  const branch = (fields?.branch as string | undefined) ?? (fields?.git as { branch?: string } | undefined)?.branch;
  return branch ? (
    <span className="flex min-w-0 items-center gap-1">
      <GitBranch className="size-3 shrink-0" />
      <span className="truncate">{branch}</span>
    </span>
  ) : null;
}

function Git() {
  const text = gitText(useFocusedTask()?.fields?.git as Parameters<typeof gitText>[0]);
  return text ? <span>{text}</span> : null;
}

function PullRequest() {
  const pr = useFocusedTask()?.fields?.pr as PR | null | undefined;
  return (
    pr && (
      <button type="button" className="hover:text-foreground" onClick={() => openUrl(pr.url)}>
        {prText(pr)}
      </button>
    )
  );
}

function Workflow() {
  const wf = useFocusedTask()?.fields?.workflow as WorkflowField | undefined;
  return (
    wf && (
      <span className={cn(wf.status === "waiting" && "text-wait")}>
        {wf.name} · {wf.step} · {wf.status}
      </span>
    )
  );
}

const time = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Clock() {
  const [now, setNow] = useState(time);
  useEffect(() => {
    const id = setInterval(() => setNow(time), 1000);
    return () => clearInterval(id);
  }, []);
  return <span>{now}</span>;
}

function Version() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (isTauri()) getVersion().then(setVersion, () => {});
  }, []);
  return version ? <span>v{version}</span> : null;
}

for (const s of [
  { id: "hints", title: "Shortcut hints", component: Hints },
  { id: "usage", title: "Usage", component: UsageMonitor },
  { id: "sessions", title: "Sessions", component: Sessions },
  { id: "connection", title: "Connection", component: Connection },
  { id: "task", title: "Task", component: Task },
  { id: "branch", title: "Branch", component: Branch },
  { id: "git", title: "Git status", component: Git },
  { id: "pr", title: "Pull request", component: PullRequest },
  { id: "workflow", title: "Workflow", component: Workflow },
  { id: "clock", title: "Clock", component: Clock },
  { id: "version", title: "Version", component: Version },
])
  registerSegment(s);
