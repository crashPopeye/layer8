import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import { show } from "@/dock/Dock";
import { usePending } from "@/lib/pending";
import { useClient } from "@/lib/react";
import { toast } from "@/shell/Toasts";
import { archivedRoots, counts, type TreeItem } from "./tasks/tree";
import { useTree } from "./tasks/use-tree";

function ArchivedRow({ item, reopenable }: { item: TreeItem; reopenable: boolean }) {
  const client = useClient();
  const reopening = usePending(item.addr) === "reopen";
  const subtasks = counts(item).subtasks;
  const unarchive = () =>
    client.doOps([{ target: item.addr, action: "reopen" }]).then(([r]) => !r.ok && toast("error", r.message ?? "reopen failed"));
  return (
    <div className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-muted">
      <span className="truncate">{item.title}</span>
      {subtasks > 0 && <span className="font-mono text-[11px] text-muted-foreground">↳{subtasks}</span>}
      <span className="ml-auto flex shrink-0 gap-1">
        <Button variant="ghost" size="xs" onClick={() => show(item.addr)}>
          Open
        </Button>
        {reopenable && (
          <Button variant="ghost" size="xs" disabled={reopening} onClick={unarchive}>
            {reopening && <Spinner className="text-current" />}
            Unarchive
          </Button>
        )}
      </span>
    </div>
  );
}

/** The archived tasks grouped by project, each to open read-only or unarchive; those of removed projects come last, open-only. */
export function ArchivedPanel() {
  const { tree, loose, error, loaded } = useTree();
  if (error) return <p className="p-3 text-muted-foreground">{error.message}</p>;
  if (!loaded) return <Loading className="p-3" />;
  const roots = archivedRoots(tree);
  const groups = [...new Set(roots.map((r) => r.project))].map((p) => ({
    key: p.addr,
    title: p.title,
    items: roots.filter((r) => r.project === p).map((r) => r.item),
  }));
  if (loose.length > 0) groups.push({ key: "app", title: "No project", items: loose });
  if (groups.length === 0) return <p className="p-3 text-muted-foreground">No archived tasks.</p>;
  return (
    <div className="grid h-full content-start gap-1 overflow-auto p-2">
      {groups.map((g) => (
        <section key={g.key}>
          <h3 className="mt-2 px-1.5 text-[11px] text-muted-foreground">{g.title}</h3>
          {g.items.map((item) => (
            <ArchivedRow key={item.addr} item={item} reopenable={g.key !== "app"} />
          ))}
        </section>
      ))}
    </div>
  );
}
