import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Loading } from "@/components/ui/spinner";
import { closeTabsOf } from "@/dock/Dock";
import { getFocus, setFocus, taskOf } from "@/lib/focus";
import { useClient } from "@/lib/react";
import { allLevels, type Addr, type Client, type Summary } from "@/lib/types";
import { diffPath, type Diff } from "@/panels/changes/model";
import { toast } from "./Toasts";

let asked: Addr | null = null;
const subscribers = new Set<() => void>();
const ask = (task: Addr | null) => {
  asked = task;
  subscribers.forEach((s) => s());
};
const subscribe = (s: () => void) => {
  subscribers.add(s);
  return () => subscribers.delete(s);
};

/** Asks the user to confirm removing a task for good. */
export function confirmRemove(task: Addr) {
  ask(task);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** What removing a task deletes: how many sub-tasks, and the worktrees with uncommitted changes or that could not be read. */
interface Losses {
  title: string;
  subtasks: number;
  dirty: { title: string; files: number }[];
  unread: string[];
}

const subtasksOf = (children: Summary[] = []): Summary[] =>
  children.filter((c) => c.kind === "task").flatMap((c) => [c, ...subtasksOf(c.children)]);

async function lossesOf(client: Client, task: Addr): Promise<Losses> {
  const node = await client.getNode(task, allLevels);
  const subtasks = subtasksOf(node.children);
  const withWorktree = [{ addr: node.addr, title: node.title, status: node.fields?.status }, ...subtasks].filter((t) => t.status !== "archived");
  const checked = await Promise.all(
    withWorktree.map(({ addr, title }) =>
      client.getJSON<Diff>(diffPath(addr, "uncommitted")).then(
        (d) => ({ title, files: d.files.length }),
        () => ({ title, files: null }),
      ),
    ),
  );
  return {
    title: node.title,
    subtasks: subtasks.length,
    dirty: checked.flatMap(({ title, files }) => (files ? [{ title, files }] : [])),
    unread: checked.filter((c) => c.files === null).map((c) => c.title),
  };
}

async function remove(client: Client, task: Addr) {
  const [r] = await client.doOps([{ target: task, action: "remove" }]);
  if (!r.ok) return toast("error", r.message ?? "remove failed");
  const removed = (r.data as { removed: Addr[] }).removed;
  closeTabsOf(removed);
  if (removed.includes(taskOf(getFocus()) ?? "")) setFocus("app");
  toast("success", removed.length === 1 ? `Removed ${task}` : `Removed ${removed.length} tasks`);
}

function Confirm({ task }: { task: Addr }) {
  const client = useClient();
  const [losses, setLosses] = useState<Losses | null>(null);
  useEffect(() => {
    let open = true;
    lossesOf(client, task).then(
      (l) => open && setLosses(l),
      (e: Error) => open && (ask(null), toast("error", e.message)),
    );
    return () => void (open = false);
  }, [client, task]);

  if (!losses)
    return (
      <>
        <DialogTitle className="text-[14px] font-medium">Remove task</DialogTitle>
        <DialogDescription asChild>
          <Loading label="Checking for uncommitted changes…" className="px-0 text-[12px]" />
        </DialogDescription>
      </>
    );
  const { title, subtasks, dirty, unread } = losses;
  return (
    <>
      <DialogTitle className="pr-6 text-[14px] font-medium">Remove “{title}”?</DialogTitle>
      <DialogDescription className="text-[12px] text-muted-foreground">
        This deletes the task{subtasks > 0 && ` and its ${count(subtasks, "sub-task")}`} from layer8, with the sessions, comments and worktrees, including files
        git ignores. Running sessions and terminals are stopped. It can’t be undone. Git branches and the artifacts folder stay on disk.
      </DialogDescription>
      {(dirty.length > 0 || unread.length > 0) && (
        <div role="alert" className="grid max-h-[40vh] gap-1 overflow-y-auto rounded-md border border-bad/50 p-3 text-[12px]">
          {dirty.length > 0 && <p>Uncommitted changes will be lost: {dirty.map((d) => `${d.title} (${count(d.files, "file")})`).join(", ")}.</p>}
          {unread.length > 0 && <p>Could not check for uncommitted changes: {unread.join(", ")}.</p>}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => ask(null)} autoFocus>
          Cancel
        </Button>
        <Button size="sm" variant="destructive" onClick={() => (ask(null), remove(client, task))}>
          Remove
        </Button>
      </div>
    </>
  );
}

/** The dialog that confirms removing a task, naming what goes with it. */
export function RemoveTaskDialog() {
  const task = useSyncExternalStore(subscribe, () => asked);
  return (
    <Dialog open={!!task} onOpenChange={(open) => !open && ask(null)}>
      <DialogContent>{task && <Confirm key={task} task={task} />}</DialogContent>
    </Dialog>
  );
}
