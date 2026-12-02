/** A Settings rule: a shortcut shown on every task or session whose fields match `when`. */
export interface Rule {
  label: string;
  on: "task" | "session";
  when?: string;
  url?: string;
  panel?: string;
}

/** A shortcut ready to show: its label and target filled from one node's fields. */
export interface Resolved {
  label: string;
  url?: string;
  panel?: string;
}

function at(path: string, fields: Record<string, unknown>): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), fields);
}

/** Whether fields satisfy a rule's condition: `path` must be non-empty, `path~text` must contain text; no condition always holds. */
export function matches(when: string | undefined, fields: Record<string, unknown>): boolean {
  if (!when) return true;
  const [path, text] = when.split("~", 2);
  const v = at(path.trim(), fields);
  if (text === undefined) return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0);
  return String(v ?? "").includes(text.trim());
}

/** Replaces each `{path}` in template with that field's value, or nothing when it is missing. */
export function fill(template: string, fields: Record<string, unknown>): string {
  return template.replace(/\{([^{}]+)\}/g, (_, path: string) => {
    const v = at(path.trim(), fields);
    return v === undefined || v === null || typeof v === "object" ? "" : String(v);
  });
}

/** The shortcuts a node shows: matching rules then pinned ones, with templates filled from its fields. */
export function shortcutsFor(node: { kind: string; fields?: Record<string, unknown> }, rules: Rule[]): Resolved[] {
  const fields = node.fields ?? {};
  const pinned = (fields.shortcuts as Resolved[] | undefined) ?? [];
  return [...rules.filter((r) => r.on === node.kind && matches(r.when, fields)), ...pinned].map((s) => ({
    label: fill(s.label, fields),
    url: s.url ? fill(s.url, fields) : undefined,
    panel: s.panel || undefined,
  }));
}
