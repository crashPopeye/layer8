import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import type { Rule } from "@/lib/shortcuts";
import { toast } from "./Toasts";

const blank: Rule = { label: "", on: "task", when: "", url: "", panel: "" };

/** The shortcut rules tasks and sessions show, edited as a list and saved together. */
export function ShortcutRules() {
  const client = useClient();
  const saved = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.shortcuts;
  const [rules, setRules] = useState<Rule[]>([]);
  useEffect(() => setRules(saved ?? []), [saved]);

  const save = (args: { shortcuts?: Rule[] }) =>
    client.doOps([{ target: "ui:settings", action: "set-shortcuts", args }]).then(([r]) => !r.ok && toast("error", r.message ?? "set-shortcuts failed"));
  const edit = (i: number, patch: Partial<Rule>) => setRules(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const text = (i: number, key: "label" | "when" | "url" | "panel", placeholder: string) => (
    <Input aria-label={key} placeholder={placeholder} value={rules[i][key] ?? ""} onChange={(e) => edit(i, { [key]: e.target.value })} />
  );

  return (
    <div className="grid content-start gap-2 text-[12px]">
      <p className="text-muted-foreground">
        Buttons shown on tasks and sessions whose fields match. <code>{"{link.url}"}</code> fills in a field; when <code>link</code> needs the field set,{" "}
        <code>link.url~linear.app</code> needs it to contain the text.
      </p>
      {rules.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_80px_1fr_1fr_70px_auto] gap-1">
          {text(i, "label", "Label")}
          <NativeSelect aria-label="on" value={r.on} onChange={(e) => edit(i, { on: e.target.value as Rule["on"] })}>
            <option value="task">task</option>
            <option value="session">session</option>
          </NativeSelect>
          {text(i, "when", "when, e.g. link")}
          {text(i, "url", "url, e.g. {link.url}")}
          {text(i, "panel", "panel")}
          <Button size="icon-sm" variant="ghost" title="Remove" onClick={() => setRules(rules.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="xs" variant="outline" onClick={() => setRules([...rules, blank])}>
          <Plus /> Add
        </Button>
        <Button size="xs" onClick={() => save({ shortcuts: rules })}>
          Save
        </Button>
        <Button size="xs" variant="ghost" onClick={() => save({})}>
          Restore defaults
        </Button>
      </div>
    </div>
  );
}
