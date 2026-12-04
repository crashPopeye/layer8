import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { taskOf, useFocus } from "@/lib/focus";
import { Loading } from "@/components/ui/spinner";
import { useClient, useNode } from "@/lib/react";
import { cn } from "@/lib/utils";
import { capabilities } from "@/panels/session/composer";
import type { Step } from "@/panels/tasks/steps";
import { walk } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";
import { toast } from "@/shell/Toasts";

/** A step as the editor holds it: args stay JSON text until saved. */
interface Row extends Omit<Step, "args"> {
  kind: "skill" | "action";
  argsText: string;
}

interface Draft {
  name: string;
  description: string;
  rows: Row[];
}

const runActions = new Set(["run-workflow", "advance", "next-step", "set-autopilot", "stop-workflow"]);

function toRow(s: Step): Row {
  return { ...s, kind: s.action ? "action" : "skill", argsText: s.args ? JSON.stringify(s.args) : "" };
}

/** The steps as save-workflow takes them; throws when a step's args are not a JSON object. */
function toSteps(rows: Row[]): Step[] {
  return rows.map(({ kind, argsText, ...s }) => {
    const step: Step =
      kind === "action"
        ? { name: s.name, action: s.action, args: argsText.trim() ? JSON.parse(argsText) : undefined }
        : { name: s.name, skill: s.skill, harness: s.harness, model: s.model, effort: s.effort };
    if (s.fanout) step.fanout = s.fanout;
    return Object.fromEntries(Object.entries(step).filter(([, v]) => v !== undefined && v !== "")) as Step;
  });
}

const scalar = (v: unknown) => (typeof v === "string" && /^[\w./:-]+$/.test(v) ? v : JSON.stringify(v));

/** The workflow as the YAML file save-workflow writes. */
export function toYaml(description: string, steps: Step[]): string {
  const lines = description ? [`description: ${scalar(description)}`] : [];
  lines.push("steps:");
  for (const s of steps) Object.entries(s).forEach(([k, v], i) => lines.push(`${i ? "    " : "  - "}${k}: ${scalar(v)}`));
  return lines.join("\n") + "\n";
}

/** The focused task, else the first task: where skills and task actions are read from. */
function useSampleTask() {
  const focused = taskOf(useFocus());
  const { tree } = useTree();
  return focused ?? walk(tree).find((i) => i.kind === "task")?.addr ?? null;
}

function Editor({ name, initial, onSaved }: { name: string; initial: Draft; onSaved: (name: string | null) => void }) {
  const client = useClient();
  const node = useNode(name ? `workflow:${name}` : "app", 0).node;
  const task = useSampleTask();
  const taskNode = useNode(task ?? "app", 0).node;
  const [draft, setDraft] = useState(initial);
  const [skills, setSkills] = useState<string[]>([]);
  useEffect(() => {
    if (!task) return;
    let alive = true;
    capabilities(client, task, "claude").then((c) => alive && setSkills((c.commands ?? []).map((c) => c.name)), () => {});
    return () => {
      alive = false;
    };
  }, [client, task]);
  const actions = (taskNode?.actions ?? []).map((a) => a.name).filter((a) => !runActions.has(a) && a !== "start-session");

  const setRow = (i: number, patch: Partial<Row>) => setDraft((d) => ({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const move = (i: number, by: number) =>
    setDraft((d) => {
      const rows = [...d.rows];
      [rows[i], rows[i + by]] = [rows[i + by], rows[i]];
      return { ...d, rows };
    });

  let steps: Step[] | null = null;
  let argsError = "";
  try {
    steps = toSteps(draft.rows);
  } catch (e) {
    argsError = `args: ${(e as Error).message}`;
  }

  async function save() {
    if (!steps) return;
    const [r] = await client.doOps([{ target: "app", action: "save-workflow", args: { name: draft.name, description: draft.description, steps } }]);
    if (!r.ok) return toast("error", r.message ?? "save-workflow failed");
    toast("info", r.message ?? `saved ${draft.name}`);
    onSaved(draft.name);
  }

  async function remove() {
    const [r] = await client.doOps([{ target: `workflow:${name}`, action: "delete-workflow" }]);
    if (!r.ok) return toast("error", r.message ?? "delete-workflow failed");
    onSaved(null);
  }

  const builtin = node?.fields?.source === "builtin";
  return (
    <div className="grid content-start gap-3">
      <datalist id="workflow-skills">
        {skills.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Name</span>
        <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="my-workflow" />
      </label>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Description</span>
        <Input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </label>
      {draft.rows.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-md border p-2" aria-label={`Step ${i + 1}`} role="group">
          <div className="flex items-center gap-2">
            <Input aria-label="Step name" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} placeholder="step-name" />
            <Select aria-label="Step kind" className="w-28" value={r.kind} options={["skill", "action"]} onValueChange={(kind) => setRow(i, { kind: kind as Row["kind"] })} />
            <Button size="icon-xs" variant="ghost" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp />
            </Button>
            <Button size="icon-xs" variant="ghost" title="Move down" disabled={i === draft.rows.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown />
            </Button>
            <Button size="icon-xs" variant="ghost" title="Remove step" onClick={() => setDraft({ ...draft, rows: draft.rows.filter((_, j) => j !== i) })}>
              <X />
            </Button>
          </div>
          {r.kind === "skill" ? (
            <div className="grid grid-cols-4 gap-2">
              <Input aria-label="Skill" className="col-span-4" list="workflow-skills" value={r.skill ?? ""} onChange={(e) => setRow(i, { skill: e.target.value })} placeholder="layer8:implement" />
              <Select
                aria-label="Harness"
                value={r.harness ?? ""}
                options={[["", "default harness"], "claude", "codex"]}
                onValueChange={(harness) => setRow(i, { harness })}
              />
              <Input aria-label="Model" value={r.model ?? ""} onChange={(e) => setRow(i, { model: e.target.value })} placeholder="model" />
              <Input aria-label="Effort" value={r.effort ?? ""} onChange={(e) => setRow(i, { effort: e.target.value })} placeholder="effort" />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Select
                aria-label="Action"
                value={r.action ?? ""}
                placeholder="pick a task action"
                options={[...new Set([...actions, r.action ?? ""])].filter(Boolean)}
                onValueChange={(action) => setRow(i, { action })}
              />
              <Input aria-label="Args" className="font-mono" value={r.argsText} onChange={(e) => setRow(i, { argsText: e.target.value })} placeholder='{"url":"…"}' />
            </div>
          )}
          <label className="flex items-center gap-2 text-muted-foreground">
            <input type="checkbox" checked={r.fanout === "subtasks"} onChange={(e) => setRow(i, { fanout: e.target.checked ? "subtasks" : "" })} />
            Run on each sub-task
          </label>
        </div>
      ))}
      <Button size="xs" variant="outline" className="justify-self-start" onClick={() => setDraft({ ...draft, rows: [...draft.rows, { name: "", kind: "skill", argsText: "" }] })}>
        <Plus />
        Add step
      </Button>
      <pre className="overflow-auto rounded-md bg-muted p-2 font-mono text-[11px]">{steps ? toYaml(draft.description, steps) : argsError}</pre>
      {builtin && draft.name === name && <p className="text-muted-foreground">Built-in: saving keeps your copy in the workflows folder, which replaces it.</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={!steps} onClick={save}>
          Save
        </Button>
        {node?.actions.some((a) => a.name === "delete-workflow") && (
          <Button size="sm" variant="ghost" onClick={remove}>
            <Trash2 />
            Delete
          </Button>
        )}
      </div>
    </div>
  );
}

function ListRow({ name, status, selected, onSelect }: { name: string; status?: string; selected: boolean; onSelect: () => void }) {
  const source = useNode(`workflow:${name}`, 0).node?.fields?.source;
  const tag = status === "invalid" ? "invalid" : source === "builtin" ? "built-in" : "user";
  return (
    <button className={cn("flex items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-accent", selected && "bg-accent")} onClick={onSelect}>
      <span className="flex-1 truncate">{name}</span>
      <span className={cn("text-[11px] text-muted-foreground", tag === "invalid" && "text-bad")}>{tag}</span>
    </button>
  );
}

function WorkflowPlaceholder({ selected, error }: { selected: string | null; error: Error | null }) {
  if (!selected) return <p className="text-muted-foreground">Pick a workflow to edit, or start a new one.</p>;
  if (error) return <p className="text-bad">{error.message}</p>;
  return <Loading className="px-0" />;
}

/** The workflows of the app: pick one to edit its steps, or start a new one, and save it to the workflows folder. */
export function WorkflowsPanel() {
  const list = useNode("app").node?.children.filter((c) => c.kind === "workflow") ?? [];
  const [selected, setSelected] = useState<string | null>(null);
  const picked = useNode(selected ? `workflow:${selected}` : "app", 0);
  const fields = selected ? picked.node?.fields : undefined;
  const initial: Draft | null =
    selected === null
      ? null
      : selected === ""
        ? { name: "", description: "", rows: [{ name: "", kind: "skill", argsText: "" }] }
        : fields
          ? { name: selected, description: String(fields.description ?? ""), rows: ((fields.steps ?? []) as Step[]).map(toRow) }
          : null;
  return (
    <div className="grid h-full grid-cols-[12rem_1fr] gap-3 overflow-hidden p-3 text-[12px]">
      <div className="grid content-start gap-1 overflow-auto">
        <Button size="xs" variant="outline" onClick={() => setSelected("")}>
          <Plus />
          New workflow
        </Button>
        {list.map((w) => (
          <ListRow key={w.addr} name={w.title} status={w.status} selected={w.title === selected} onSelect={() => setSelected(w.title)} />
        ))}
      </div>
      <div className="overflow-auto">
        {initial ? (
          <Editor key={selected} name={selected!} initial={initial} onSaved={setSelected} />
        ) : (
          <WorkflowPlaceholder selected={selected} error={picked.error} />
        )}
      </div>
    </div>
  );
}
