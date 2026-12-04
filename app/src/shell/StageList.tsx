import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useClient, useNode } from "@/lib/react";
import { useStages } from "@/panels/tasks/stage";
import { toast } from "./Toasts";

/** The ordered statuses tasks can be set to, edited as a list and saved together. */
export function StageList() {
  const client = useClient();
  const saved = useStages();
  const loaded = !!useNode("ui:settings", 0).node;
  const [stages, setStages] = useState<string[]>([]);
  useEffect(() => setStages(saved ?? []), [saved]);

  const save = (args: { stages?: string[] }) =>
    client.doOps([{ target: "ui:settings", action: "set-stages", args }]).then(([r]) => !r.ok && toast("error", r.message ?? "set-stages failed"));
  const move = (i: number, to: number) => {
    const next = [...stages];
    [next[i], next[to]] = [next[to], next[i]];
    setStages(next);
  };

  return (
    <div className="grid content-start gap-2 text-[12px]">
      <p className="text-muted-foreground">
        The statuses a task can be set to, in order; new tasks start with the first. Tasks keep a renamed or removed status until you change it.
      </p>
      {stages.map((s, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto_auto_auto] gap-1">
          <Input aria-label={`Status ${i + 1}`} value={s} onChange={(e) => setStages(stages.map((v, j) => (j === i ? e.target.value : v)))} />
          <Button size="icon-sm" variant="ghost" title="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}>
            <ArrowUp />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Move down" disabled={i === stages.length - 1} onClick={() => move(i, i + 1)}>
            <ArrowDown />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Remove" onClick={() => setStages(stages.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="xs" variant="outline" onClick={() => setStages([...stages, ""])}>
          <Plus /> Add
        </Button>
        <Button size="xs" disabled={!loaded} onClick={() => save({ stages })}>
          Save
        </Button>
        <Button size="xs" variant="ghost" onClick={() => save({})}>
          Reset to default
        </Button>
      </div>
    </div>
  );
}
