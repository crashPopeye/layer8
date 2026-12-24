import { FolderGit2, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import { addProject } from "@/lib/add-project";
import { usePending } from "@/lib/pending";
import { useClient, useNode } from "@/lib/react";
import { cn } from "@/lib/utils";
import type { Addr, Op } from "@/lib/types";
import { toast } from "@/shell/Toasts";
import { TitleInput } from "./tasks/card";
import { DropLine, useReorder } from "./tasks/reorder";
import { quickProject, walk, type TreeItem } from "./tasks/tree";
import { useTree } from "./tasks/use-tree";

function useRun() {
  const client = useClient();
  return (op: Op) => client.doOps([op]).then(([r]) => !r.ok && toast("error", r.message ?? `${op.action} failed`));
}

function ProjectRow({ item, siblings }: { item: TreeItem; siblings: Addr[] }) {
  const run = useRun();
  const path = useNode(item.addr, 0).node?.fields?.path as string | undefined;
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const pending = usePending(item.addr);
  const reorder = useReorder(item.addr, item.title, renaming || removing || pending ? [] : siblings);
  const live = walk(item.children).filter((t) => t.status !== "archived").length;
  if (removing)
    return (
      <div className="flex items-center gap-1.5 rounded-md bg-muted px-1.5 py-1">
        <span className="truncate">
          Remove {item.title}?{live > 0 && ` Its ${live} live task${live === 1 ? "" : "s"} will be archived.`}
        </span>
        <span className="ml-auto flex shrink-0 gap-1">
          <Button variant="ghost" size="xs" onClick={() => setRemoving(false)}>
            Cancel
          </Button>
          <Button variant="destructive" size="xs" onClick={() => (setRemoving(false), run({ target: item.addr, action: "remove" }))}>
            Remove
          </Button>
        </span>
      </div>
    );
  return (
    <div
      aria-disabled={pending === "remove"}
      {...reorder.props}
      className={cn("relative flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted", pending === "remove" && "pointer-events-none opacity-60", reorder.dragging && "opacity-50")}
    >
      {reorder.ghost}
      {reorder.side && <DropLine side={reorder.side} />}
      {pending ? <Spinner /> : <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />}
      {renaming ? (
        <TitleInput
          label="Project name"
          title={item.title}
          onRename={(name) => run({ target: item.addr, action: "rename", args: { name } })}
          onClose={() => setRenaming(false)}
          className="font-normal"
        />
      ) : (
        <>
          <span className="truncate">{item.title}</span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">{path}</span>
        </>
      )}
      <span className="ml-auto flex shrink-0 gap-1">
        <Button variant="ghost" size="xs" disabled={!!pending} onClick={() => setRenaming(true)}>
          Rename
        </Button>
        <Button variant="ghost" size="xs" disabled={!!pending} onClick={() => setRemoving(true)}>
          Remove
        </Button>
      </span>
    </div>
  );
}

/** Every project with its folder, to add, rename or remove; removing one archives its live tasks after a confirmation. */
export function ProjectsPanel() {
  const client = useClient();
  const { tree, error, loaded } = useTree();
  const add = () => addProject(client).then((r) => r && !r.ok && toast("error", r.message ?? "add-project failed"));
  const projects = tree.filter((p) => p.addr !== quickProject);
  return (
    <div className="grid h-full content-start gap-1 overflow-auto p-2">
      <div className="flex items-center px-1.5 text-[11px] text-muted-foreground">
        <span className="flex-1">Projects</span>
        <Button variant="ghost" size="xs" onClick={add}>
          <Plus />
          Add project
        </Button>
      </div>
      {error && <p className="px-1.5 text-bad">{error.message}</p>}
      {projects.map((p) => (
        <ProjectRow key={p.addr} item={p} siblings={projects.map((q) => q.addr)} />
      ))}
      {!loaded && <Loading />}
      {loaded && projects.length === 0 && !error && <p className="px-1.5 text-muted-foreground">No projects yet. Add a git repository.</p>}
    </div>
  );
}
