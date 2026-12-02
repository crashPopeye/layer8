import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { actionTitle } from "@/lib/palette";
import { argsFrom, fieldsOf, type Values } from "@/lib/schema";
import type { Action } from "@/lib/types";

/** A form for one action's args, generated from its JSON Schema. */
export function ActionForm({
  action,
  onSubmit,
}: {
  action: Action;
  onSubmit: (args: Record<string, unknown>) => Promise<string | null>;
}) {
  const fields = fieldsOf(action.args);
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (name: string, v: string | boolean) => setValues((old) => ({ ...old, [name]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const built = argsFrom(fields, values);
    if ("error" in built) return setError(built.error);
    setBusy(true);
    setError(await onSubmit(built.args).finally(() => setBusy(false)));
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      {fields.map((f, i) => (
        <label key={f.name} className="grid gap-1 text-[12px]">
          <span className="text-muted-foreground">
            {f.name}
            {f.required && <span className="text-primary"> *</span>}
          </span>
          {f.kind === "boolean" ? (
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={values[f.name] === true}
              onChange={(e) => set(f.name, e.target.checked)}
            />
          ) : f.kind === "enum" ? (
            <Select
              aria-label={f.name}
              value={String(values[f.name] ?? "")}
              placeholder="Choose…"
              options={[...(f.required ? [] : [["", "none"] as const]), ...f.options!.map(String)]}
              onValueChange={(v) => set(f.name, v)}
              autoFocus={i === 0}
            />
          ) : f.kind === "json" || f.name === "content" ? (
            <Textarea
              value={String(values[f.name] ?? "")}
              placeholder={f.description}
              onChange={(e) => set(f.name, e.target.value)}
              autoFocus={i === 0}
            />
          ) : (
            <Input
              type={f.kind === "number" ? "number" : "text"}
              value={String(values[f.name] ?? "")}
              placeholder={f.description}
              onChange={(e) => set(f.name, e.target.value)}
              autoFocus={i === 0}
            />
          )}
        </label>
      ))}
      {error && <p className="text-[12px] text-bad">{error}</p>}
      <Button type="submit" size="sm" disabled={busy} autoFocus={fields.length === 0}>
        {actionTitle(action.name)}
      </Button>
    </form>
  );
}
