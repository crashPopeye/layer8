import type { SessionEvent } from "@/lib/types";
import type { Paste } from "./paste";

export type { SessionEvent };

export interface Image {
  mediaType: string;
  data: string;
}

export type Item =
  | { kind: "user"; key: string; id?: string; delivered?: boolean; text: string; files?: string[]; images?: Image[]; pastes?: Paste[]; by?: string }
  | { kind: "text" | "thinking"; key: string; text: string; streaming?: boolean }
  | ToolItem
  | ApprovalItem
  | { kind: "result"; key: string; data: Record<string, any> }
  | { kind: "error"; key: string; message: string };

export interface ToolItem {
  kind: "tool";
  key: string;
  name: string;
  input: any;
  result?: { text: string; isError: boolean };
  children: Item[];
}

export interface ApprovalItem {
  kind: "approval";
  key: string;
  id: number;
  tool: string;
  input: any;
  description?: string;
  decision: string;
  always?: boolean;
}

/** A session's transcript folded from its events: top-level items, subagent work nested under the tool that started it. */
export interface Transcript {
  items: Item[];
  /** For each tool use id, the chain of tool ids that contains it. */
  paths: Record<string, string[]>;
  lastId: number;
  partials: number;
  /** Slash-command descriptions by name, as the harness listed them. */
  commands: Record<string, string>;
  /** What each background task still running does, as of the harness's last report. */
  background: string[];
}

export const empty: Transcript = { items: [], paths: {}, lastId: 0, partials: 0, commands: {}, background: [] };

const copy = (it: Item): Item => (it.kind === "tool" ? { ...it, children: [...it.children] } : { ...it });

function lastIndex(list: Item[], pred: (it: Item) => boolean): number {
  for (let i = list.length - 1; i >= 0; i--) if (pred(list[i])) return i;
  return -1;
}

/** Folds a batch of events; each list, item and map the batch touches is copied once, so the input transcript is never mutated and is returned as is when nothing changed. */
export function reduceAll(events: SessionEvent[], t: Transcript = empty): Transcript {
  const d = { ...t };
  const owned = new WeakSet<object>();
  const own = <T extends object>(x: T, clone: (x: T) => T): T => {
    if (owned.has(x)) return x;
    const c = clone(x);
    owned.add(c);
    return c;
  };
  const fresh = <T extends Item>(it: T): T => (owned.add(it), it);
  let changed = false;

  const list = (path: string[]): Item[] => {
    changed = true;
    let l = (d.items = own(d.items, (x) => [...x]));
    for (const id of path) {
      const i = lastIndex(l, (it) => it.kind === "tool" && it.key === id);
      if (i < 0) return [];
      l = (l[i] = own(l[i], copy) as ToolItem).children;
    }
    return l;
  };
  const patch = (l: Item[], i: number, fields: object) => i >= 0 && (l[i] = Object.assign(own(l[i], copy), fields));
  const patchLast = (l: Item[], match: (it: Item) => boolean, fields: object) => patch(l, lastIndex(l, match), fields);
  const settle = (l: Item[]) => l.forEach((it, i) => (it.kind === "text" || it.kind === "thinking") && it.streaming && patch(l, i, { streaming: false }));

  for (const e of events) {
    if (e.id !== undefined) {
      if (e.id <= d.lastId) continue;
      d.lastId = e.id;
      changed = true;
    }
    const data = e.data ?? {};
    const parent = data.parentToolUseId;
    const path = typeof parent === "string" && parent in d.paths ? [...d.paths[parent], parent] : [];
    const key = e.id !== undefined ? `e${e.id}` : `p${d.partials}`;

    switch (e.type) {
      case "text":
      case "thinking": {
        const kind = e.type;
        const text: string = data.text ?? "";
        const l = list(path);
        if (e.partial) {
          d.partials++;
          const last = l.at(-1);
          if (last?.kind === kind && last.streaming) (l[l.length - 1] = own(last, copy) as typeof last).text += text;
          else l.push(fresh({ kind, key, text, streaming: true }));
          break;
        }
        const i = l.findIndex((it) => it.kind === kind && it.streaming);
        if (i < 0) l.push(fresh({ kind, key, text }));
        else l[i] = fresh({ kind, key: l[i].key, text });
        break;
      }
      case "tool_use": {
        if (e.partial) break;
        const id = String(data.id ?? key);
        list(path).push(fresh({ kind: "tool", key: id, name: data.name ?? "?", input: data.input ?? {}, children: [] }));
        d.paths = own(d.paths, (x) => ({ ...x }));
        d.paths[id] = path;
        break;
      }
      case "tool_result": {
        const id = String(data.toolUseId);
        if (!(id in d.paths)) break;
        const result = { text: resultText(data.content), isError: !!data.isError };
        patchLast(list(d.paths[id]), (it) => it.kind === "tool" && it.key === id, { result });
        break;
      }
      case "approval":
        if (data.decision === "pending")
          list([]).push(
            fresh({ kind: "approval", key, id: data.approval, tool: data.tool, input: data.input, description: data.description, decision: "pending" }),
          );
        else patchLast(list([]), (it) => it.kind === "approval" && it.id === data.approval, { decision: data.decision, always: data.always });
        break;
      case "user":
        list([]).push(fresh({ kind: "user", key, id: data.id, text: data.text ?? "", files: data.files, images: data.images, pastes: data.pastes, by: data.by }));
        break;
      case "system":
        if (data.subtype === "background_tasks_changed") {
          d.background = (data.tasks ?? []).map((task: { description?: string }) => task.description ?? "");
          changed = true;
          break;
        }
        if (!Array.isArray(data.commands)) break;
        d.commands = own(d.commands, (x) => ({ ...x }));
        for (const c of data.commands) d.commands[c.name] = decodeEntities(c.description ?? "");
        changed = true;
        break;
      case "delivered":
        patchLast(list([]), (it) => it.kind === "user" && it.id === data.id, { delivered: true });
        break;
      case "result":
      case "error": {
        const l = list([]);
        settle(l);
        l.push(fresh(e.type === "result" ? { kind: "result", key, data } : { kind: "error", key, message: String(data.message ?? "error") }));
      }
    }
  }
  return changed ? d : t;
}

/** Folds one event into the transcript; stored events at or below lastId are skipped as already seen. */
export const reduce = (t: Transcript, e: SessionEvent): Transcript => reduceAll([e], t);

const decodeEntities = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Whether a user message waits for the agent to take it in while the session is busy. */
export function isQueued(item: Item, status: string): boolean {
  return item.kind === "user" && !!item.id && !item.delivered && ["queued", "starting", "running", "waiting"].includes(status);
}

/** Flattens a tool result's content, a string or a list of content blocks, to text. */
export function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content == null ? "" : JSON.stringify(content, null, 2);
  return content.map((b) => (b?.type === "text" ? b.text : b?.type === "image" ? "[image]" : JSON.stringify(b))).join("\n");
}

/** The command a message is made of alone, `/layer8:implement` → `layer8:implement`, or null. */
export function bareCommand(text: string): string | null {
  return /^\/([\w:.-]+)$/.exec(text.trim())?.[1] ?? null;
}

/** Turns `mcp__server__tool` into `server · tool`. */
export function toolLabel(name: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  return m ? `${m[1]} · ${m[2]}` : name;
}

/** The one-line gist of a tool call's input. */
export function toolSummary(name: string, input: any): string {
  if (!input || typeof input !== "object") return "";
  if (name === "mcp__layer8__do" && Array.isArray(input.ops))
    return input.ops.map((o: any) => `${o.target} → ${o.action}${o.args ? " " + JSON.stringify(o.args) : ""}`).join(", ");
  if (name === "TodoWrite" && Array.isArray(input.todos)) return `${input.todos.length} todos`;
  const first =
    input.file_path ?? input.notebook_path ?? input.command ?? input.pattern ?? input.url ?? input.query ?? input.description ?? input.skill;
  const s = first ?? Object.values(input).find((v) => typeof v === "string") ?? JSON.stringify(input);
  const line = String(s).split("\n")[0];
  return name === "Grep" && input.path ? `${line} in ${input.path}` : line;
}

export interface DiffLine {
  kind: "add" | "del" | "ctx";
  text: string;
}

const context = 2;

function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const ctx = (lines: string[]) => lines.map((text) => ({ kind: "ctx" as const, text }));
  return [
    ...ctx(a.slice(Math.max(0, head - context), head)),
    ...a.slice(head, a.length - tail).map((text) => ({ kind: "del" as const, text })),
    ...b.slice(head, b.length - tail).map((text) => ({ kind: "add" as const, text })),
    ...ctx(a.slice(a.length - tail, a.length - tail + context)),
  ];
}

/** The mini-diff of an Edit, MultiEdit or Write call, or null for other tools. */
export function editDiff(name: string, input: any): { lines: DiffLine[]; added: number; deleted: number } | null {
  let lines: DiffLine[];
  if (name === "Edit") lines = lineDiff(input?.old_string ?? "", input?.new_string ?? "");
  else if (name === "MultiEdit" && Array.isArray(input?.edits))
    lines = input.edits.flatMap((e: any) => lineDiff(e.old_string ?? "", e.new_string ?? ""));
  else if (name === "Write") lines = lineDiff("", input?.content ?? "");
  else return null;
  return {
    lines,
    added: lines.filter((l) => l.kind === "add").length,
    deleted: lines.filter((l) => l.kind === "del").length,
  };
}

/** An agent turn's work folded into one row: its thinking, tool calls and passing notes. */
export interface WorkItem {
  kind: "work";
  key: string;
  items: Item[];
  done: boolean;
  ms?: number;
}

const shows = (it: Item, pending: Set<number>) =>
  it.kind === "user" ||
  it.kind === "error" ||
  (it.kind === "approval" && pending.has(it.id)) ||
  (it.kind === "result" && !!it.data.isError);

const longText = 300;

/** Whether the text at i is meant for the user rather than a passing note: it closes a turn, introduces a question, or is long enough to be an answer. */
function addressed(turn: Item[], i: number): boolean {
  const it = turn[i];
  if (it.kind !== "text") return false;
  const next = turn.slice(i).find((n) => n.kind !== "text" && n.kind !== "user");
  return !next || next.kind === "result" || (next.kind === "tool" && next.name === "AskUserQuestion") || it.text.length >= longText;
}

const ends = (it?: Item) => it?.kind === "result" || it?.kind === "error";

/** The background tasks a session between two turns waits for. */
export function awaited(t: Transcript, status: string): string[] {
  return status === "running" && ends(t.items.at(-1)) ? t.background : [];
}

/** Splits a transcript into turns. A turn the agent took in lasts until its result or error, whatever the user sends meanwhile; one without delivery records, as in imported sessions, lasts until the next user message. */
function turns(items: Item[]): Item[][] {
  const out: Item[][] = [];
  let live = false;
  items.forEach((it, i) => {
    const ended = ends(items[i - 1]);
    if (i === 0 || ended || (it.kind === "user" && !live)) {
      out.push([]);
      live = ended || (it.kind === "user" && !!it.delivered);
    }
    out.at(-1)!.push(it);
  });
  return out;
}

/** The transcript as a conversation: user messages, text addressed to the user and anything waiting on them stay; the rest of each turn folds into a WorkItem. Only the last `shown` items are kept. */
export function fold(items: Item[], pending: Set<number>, shown = items.length): (Item | WorkItem)[] {
  const kept = new Set(items.slice(-shown));
  return turns(items).flatMap((whole) => {
    const turn = whole.filter((it) => kept.has(it));
    const visible = turn.map((it, i) => shows(it, pending) || addressed(turn, i));
    const work = turn.filter((_, i) => !visible[i]);
    const result = turn.find((it) => it.kind === "result");
    return turn.flatMap((it, i): (Item | WorkItem)[] => {
      if (visible[i]) return [it];
      if (it !== work[0] || it === result) return [];
      return [{ kind: "work", key: `w${it.key}`, items: work, done: turn.some(ends), ms: Number(result?.data.durationMs) || undefined }];
    });
  });
}
