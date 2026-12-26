import { isTauri } from "@tauri-apps/api/core";
import { ArrowUp, AtSign, ChevronDown, ImagePlus, Paperclip, Square, X, Zap } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import { AutopilotSwitch } from "@/components/autopilot-switch";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { arm, useArmed } from "@/lib/armed";
import { editable } from "@/lib/editable";
import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { inSight, whenInSight } from "@/lib/sight";
import { readDropped } from "@/lib/tauri";
import type { Addr, Client, Result, Summary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { initial, isEsc, normalCaret, press, refocus, selection, type Buffer, type EditorState, type Mode } from "@/lib/vim-edit";
import { walk } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";
import { apply, rank, trigger, type MenuItem } from "./menu";
import type { Image } from "./model";
import { collapses, copyText, erase, expand, label, replace, snap, spans, type Held } from "./paste";
import { ModelControl, type Model, type Settings } from "./settings";
import { draftTab } from "@/dock/content";
import { openSession } from "@/dock/Dock";
import { BranchChip } from "./worktree";

interface Capabilities {
  commands?: { name: string; description: string; argumentHint?: string; plugin?: string }[];
  models?: Model[];
}

/** How long after the first Esc a second one interrupts, in milliseconds. */
const escWindow = 600;

/** How long a read takes before its placeholder shows, in milliseconds: a fast one must not flash. */
const tileDelay = 150;

/** The dropped files that may come back as an image; the same list as `dropped_image` in main.rs. */
const imageFile = /\.(png|jpe?g|gif|webp)$/i;

/** The label the composer shows for each vim mode but insert. */
const modeLabel: Record<Mode, string> = { insert: "", normal: "NORMAL", visual: "VISUAL", "visual-line": "VISUAL LINE" };

const capsCache = new Map<string, Promise<Capabilities>>();

/** What a harness offers in the task's worktree, fetched once per task and harness. */
export function capabilities(client: Client, task: Addr, harness: string): Promise<Capabilities> {
  const key = `${task}\0${harness}`;
  if (!capsCache.has(key)) {
    const p = client.getJSON<Capabilities>(`/api/capabilities?task=${encodeURIComponent(task)}&harness=${harness}`);
    p.catch(() => capsCache.delete(key));
    capsCache.set(key, p);
  }
  return capsCache.get(key)!;
}

/** The items of the `/` menu: every command and skill, with its plugin and description. */
export function commandItems(caps: Capabilities | null): MenuItem[] {
  return (caps?.commands ?? []).map((c) => ({
    label: `/${c.name}`,
    detail: [c.plugin, c.description].filter(Boolean).join(" · "),
    insert: `/${c.name} `,
  }));
}

/** The items of the `@` menu: artifacts, tree nodes and worktree files. */
export function referenceItems(artifactsDir: string, artifacts: Summary[], nodes: Addr[], files: string[]): MenuItem[] {
  return [
    ...artifacts.map((a) => ({ label: a.title, group: "artifact", insert: `@${artifactsDir}/${a.title} ` })),
    ...nodes.map((n) => ({ label: n, group: "node", insert: `@layer8://${n.replace(":", "/")} ` })),
    ...files.map((f) => ({ label: f, group: "file", insert: `@${f} ` })),
  ];
}

const readImage = (f: File) =>
  new Promise<Image & { name: string }>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name, mediaType: f.type, data: String(r.result).split(",")[1] });
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });

/** A sub-task name from the first words of a prompt. */
export function subtaskName(prompt: string): string {
  const words = prompt.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, 4).join("-") || "session";
}

/** Writes to a session of the task or starts a new one: ⏎ sends, ⌘⏎ sends now into a running turn, ⇧⏎ breaks the line, `/` and `@` complete, Esc leaves the input and Esc twice interrupts. With ui:settings.vimEditor on, the box has vim modes: Esc goes from insert to normal mode, and Esc in normal mode leaves it; ⌃[ is the same as Esc. With create, task is a project and the first message creates the task the session starts in. */
export function Composer({
  task,
  session,
  sessions,
  create,
}: {
  task: Addr;
  session: Addr | null;
  sessions: Summary[];
  create?: (body: string) => Promise<Result>;
}) {
  const client = useClient();
  const { tree } = useTree();
  const [target, setTarget] = useState<Addr | null>(session);
  useEffect(() => setTarget(session), [session]);
  const taskNode = useNode(task, 0).node;
  const targetNode = useNode(target ?? task, 0).node;
  const live = target && targetNode?.addr === target ? targetNode : null;
  const armed = useArmed(session ? "" : task);

  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [images, setImages] = useState<(Image & { name: string })[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  /** How many batches of attachments are being read; nothing is sent until it is 0. */
  const [reading, setReading] = useState(0);
  /** The names of the images to show a placeholder for, one list per batch. */
  const [tiles, setTiles] = useState<string[][]>([]);
  const [held, setHeld] = useState<Held[]>([]);
  const pasteNo = useRef(0);
  const ui = useNode("ui:settings", 0).node?.fields as UiSettings | undefined;
  const defaults = ui?.defaults;
  const vimOn = !!ui?.vimEditor;
  // The vim engine's state, and the buffer it last showed, so a key in visual mode knows which end is the caret.
  const vim = useRef<EditorState>(initial());
  const shown = useRef<Buffer | null>(null);
  const [mode, setMode] = useState<Mode>("insert");
  const vimMode: Mode = vimOn ? mode : "insert";
  /** The engine's mode now, which React state only shows after the next render. */
  const engineMode = (): Mode => (vimOn ? vim.current.mode : "insert");
  const [edits, setEdits] = useState<Partial<Settings>>({});
  const { harness = "claude", model = "", effort = "", permissionMode = "" } = defaults ?? {};
  const draft: Settings = { harness, model, effort, permissionMode, ...edits };
  const [fresh, setFresh] = useState(false);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [worktree, setWorktree] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // A new task's draft focuses its box once its tab shows, which is a frame after it mounts.
  useEffect(() => {
    if (create) whenInSight(box.current, () => box.current?.focus());
  }, []);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The caret, or the selection, to set once the next text renders. */
  const nextCaret = useRef<number | [number, number] | null>(null);
  const lastEsc = useRef(0);
  const created = useRef<Result | null>(null);

  const f = live?.fields ?? {};
  const settings: Settings = live
    ? { harness: String(f.harness ?? "claude"), model: String(f.model ?? ""), effort: String(f.effort ?? ""), permissionMode: String(f.permissionMode ?? "") }
    : draft;

  useEffect(() => {
    let alive = true;
    capabilities(client, task, settings.harness).then((c) => alive && setCaps(c), () => alive && setCaps({}));
    return () => {
      alive = false;
    };
  }, [client, task, settings.harness]);

  const t = trigger(text, caret);
  const open = vimMode === "insert" && t && t.start !== dismissed ? t : null;
  useEffect(() => {
    if (open?.char !== "@" || worktree) return;
    if (create) return setWorktree([]);
    client.getJSON<{ files: string[] }>(`/api/files?task=${encodeURIComponent(task)}`).then(
      (r) => setWorktree(r.files),
      () => setWorktree([]),
    );
  }, [client, task, open?.char, worktree]);

  const items = useMemo(() => {
    if (!open) return [];
    if (open.char === "/") return rank(commandItems(caps), open.query);
    const fields = taskNode?.fields ?? {};
    const nodes = walk(tree).flatMap((i) => (i.kind === "task" ? [i.addr, ...i.sessions.map((s) => s.addr)] : []));
    return rank(referenceItems(String(fields.artifacts ?? ""), (fields.artifactFiles ?? []) as Summary[], nodes, worktree ?? []), open.query);
  }, [open?.char, open?.query, caps, taskNode, tree, worktree]);
  useEffect(() => setIndex(0), [open?.char, open?.query]);
  useEffect(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }), [index, items]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    if (nextCaret.current !== null) {
      const at = nextCaret.current;
      el.setSelectionRange(...(typeof at === "number" ? ([at, at] as const) : at));
      nextCaret.current = null;
    }
  }, [text]);

  useEffect(() => {
    if (!isTauri()) return;
    let off: (() => void) | undefined;
    let alive = true;
    import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
      getCurrentWebview()
        .onDragDropEvent((e) => {
          const p = e.payload;
          if (p.type === "drop" && inSight(box.current)) addDropped(p.paths);
        })
        .then((u) => (alive ? (off = u) : u())),
    );
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  function edit(value: string, at: number) {
    setText(value);
    setCaret(at);
    if (dismissed !== null && trigger(value, at)?.start !== dismissed) setDismissed(null);
  }

  function pick(item: MenuItem) {
    if (!open) return;
    const next = apply(text, caret, open, item);
    nextCaret.current = next.caret;
    edit(next.text, next.caret);
  }

  async function run(target: Addr, action: string, args?: unknown) {
    const [r] = await client.doOps([{ target, action, args }]);
    if (!r.ok) setError(r.message ?? `${action} failed`);
    return r;
  }

  function openIn(where: string) {
    if (where === "layer8") return run(task, "open-terminal");
    if (where === "task-folder") return run(task, "open-folder", { target: "terminal" });
    return run(task, "open", { target: where });
  }

  async function send(now = false) {
    if (reading) return;
    const { text: body, pastes } = expand(text.trim(), held);
    if (busy || (!body && !images.length && !files.length)) return;
    setBusy(true);
    setError(null);
    const pasted = pastes.length ? { pastes } : {};
    const attachments = {
      ...(files.length && { files }),
      ...(images.length && { images: images.map(({ mediaType, data }) => ({ mediaType, data })) }),
    };
    const say = { text: body, ...pasted, ...attachments };
    let ok: boolean;
    if (target) ok = (await run(target, "say", now ? { ...say, now } : say)).ok;
    else {
      const home = create ? await createOnce(body) : fresh ? await run(task, "create-subtask", { name: subtaskName(body) }) : { ok: true, addr: task };
      const attached = files.length > 0 || images.length > 0;
      const opts = Object.fromEntries(Object.entries(draft).filter(([, v]) => v));
      const started = !home.ok
        ? home
        : armed
          ? await run(home.addr, "run-workflow", { ...armed, prompt: body, ...pasted })
          : await run(home.addr, "start-session", attached ? { ...opts, title: body.split("\n")[0].slice(0, 60) || "Session" } : { ...opts, prompt: body, ...pasted });
      if (armed && started.ok) arm(task, null);
      ok = started.ok && (!attached || (await run(started.addr, "say", armed ? { ...attachments, text: "" } : say)).ok);
      if (started.ok) openSession(started.addr, home.addr, create ? draftTab(task).id : undefined);
    }
    setBusy(false);
    if (!ok) return;
    edit("", 0);
    const v = vim.current;
    vim.current = { ...v, undo: [], redo: [], insertStart: v.mode === "insert" ? { text: "", caret: 0 } : undefined, recording: undefined };
    shown.current = null;
    // What was attached while the message was on its way stays for the next one.
    setImages((old) => old.filter((x) => !images.includes(x)));
    setFiles((old) => old.filter((x) => !files.includes(x)));
    setHeld([]);
    pasteNo.current = 0;
  }

  async function createOnce(body: string) {
    if (created.current) return created.current;
    const r = await create!(body);
    if (!r.ok) setError(r.message ?? "create-task failed");
    else created.current = r;
    return r;
  }

  function interrupt() {
    if (target && ["running", "waiting"].includes(String(f.status))) run(target, "interrupt");
  }
  const interruptNow = useRef(interrupt);
  interruptNow.current = interrupt;
  const vimOnNow = useRef(vimOn);
  vimOnNow.current = vimOn;

  // The first Esc leaves the input, so the second one reaches the window: only this composer, whose input it left, interrupts.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isEsc(e) || (e.key !== "Escape" && !vimOnNow.current) || e.defaultPrevented || editable(e.target) || Date.now() - lastEsc.current >= escWindow) return;
      lastEsc.current = 0;
      interruptNow.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Runs a key through the vim engine; says whether it took it. */
  function vimKey(e: KeyboardEvent<HTMLTextAreaElement>): boolean {
    const el = e.currentTarget;
    const state = vim.current;
    // An open `/` or `@` list takes its keys first, and Esc closes it before it goes to normal mode.
    if (state.mode === "insert" && open) return false;
    let buffer: Buffer = { text, caret: el.selectionStart };
    const last = shown.current;
    if (state.mode !== "insert" && last && last.text === text) {
      const [s, end] = selection(last, state.mode);
      buffer = el.selectionStart === s && el.selectionEnd === end ? last : { ...buffer, anchor: last.anchor };
    }
    const r = press(e.nativeEvent, buffer, state);
    if (!r.handled) return false;
    e.preventDefault();
    vim.current = r.state;
    setMode(r.state.mode);
    if (r.leave) {
      el.blur();
      lastEsc.current = Date.now();
      return true;
    }
    if (r.send) {
      send();
      return true;
    }
    shown.current = r.buffer;
    const range = selection(r.buffer, r.state.mode);
    if (r.buffer.text !== text) {
      nextCaret.current = range;
      edit(r.buffer.text, r.buffer.caret);
    } else {
      el.setSelectionRange(...range);
      setCaret(r.buffer.caret);
    }
    return true;
  }

  /** The box starts in insert mode each time it takes the focus, with the block of normal mode gone. */
  function onFocus() {
    const el = box.current;
    if (!vimOn || !el) return;
    if (vim.current.mode !== "insert") el.setSelectionRange(el.selectionStart, el.selectionStart);
    vim.current = refocus(vim.current, { text, caret: el.selectionStart });
    shown.current = null;
    setMode("insert");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (vimOn && vimKey(e)) return;
    if (open && items.length) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (move) {
        e.preventDefault();
        return setIndex((index + move + items.length) % items.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return pick(items[index]);
      }
    }
    if (e.key === "Escape" || (vimOn && isEsc(e))) {
      e.preventDefault();
      if (open) return setDismissed(open.start);
      if (Date.now() - lastEsc.current < escWindow) {
        lastEsc.current = 0;
        return interrupt();
      }
      box.current?.blur();
      lastEsc.current = Date.now();
      return;
    }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.altKey && !e.metaKey && !e.ctrlKey && !e.nativeEvent.isComposing) {
      const r = erase(text, held, e.currentTarget.selectionStart, e.currentTarget.selectionEnd, e.key);
      if (r) {
        e.preventDefault();
        nextCaret.current = r.caret;
        edit(r.text, r.caret);
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(running && (e.metaKey || e.ctrlKey));
    }
  }

  function addImages(list: FileList | File[]) {
    const imgs = [...list].filter((x) => x.type.startsWith("image/"));
    return attach(imgs.map((f) => ({ name: f.name, read: readImage(f) })));
  }

  /** Attaches files dropped on the window: as images when only the app may read them, otherwise by their path. */
  function addDropped(paths: string[]) {
    return attach(paths.map((path) => ({ name: path.split("/").pop()!, path, read: readDropped(path) })));
  }

  /** Attaches each item as the image it reads, or by its path when it reads null. The drop listener keeps the first render's copy of this, so it must not read state. */
  async function attach(items: { name: string; path?: string; read: Promise<(Image & { name: string }) | null> }[]) {
    if (!items.length) return;
    // Rendered at once: a drop is not a React event, and an Enter right after it must find the lock.
    flushSync(() => setReading((n) => n + 1));
    const names = items.filter((x) => !x.path || imageFile.test(x.path)).map((x) => x.name);
    const timer = setTimeout(() => setTiles((old) => [...old, names]), tileDelay);
    const imgs: (Image & { name: string })[] = [];
    const paths: string[] = [];
    const failed: string[] = [];
    (await Promise.allSettled(items.map((x) => x.read))).forEach((r, i) => {
      const { name, path } = items[i];
      if (r.status === "rejected") failed.push(`Could not attach ${name}: ${r.reason}.${path ? " Paste the image instead." : ""}`);
      else if (r.value) imgs.push(r.value);
      else if (path) paths.push(path);
    });
    clearTimeout(timer);
    setTiles((old) => old.filter((b) => b !== names));
    setImages((old) => [...old, ...imgs]);
    setFiles((old) => [...new Set([...old, ...paths])]);
    setError(failed.length ? failed.join(" ") : null);
    setReading((n) => n - 1);
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    if ([...e.clipboardData.files].some((x) => x.type.startsWith("image/"))) {
      e.preventDefault();
      return addImages(e.clipboardData.files);
    }
    const pasted = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const collapse = collapses(pasted);
    const m = engineMode();
    // Outside insert mode the paste is ours: in normal mode it goes before the block instead of replacing it.
    if (!collapse && m === "insert") return;
    e.preventDefault();
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    let insert = pasted;
    if (collapse) {
      const n = ++pasteNo.current;
      const h = { n, label: label(n, pasted), text: pasted };
      setHeld([...held, h]);
      insert = h.label;
    }
    const next = replace(text, held, start, m === "normal" ? start : end, insert);
    if (m === "insert") nextCaret.current = next.caret;
    else {
      vim.current = { ...vim.current, mode: "normal", pending: "", undo: [...vim.current.undo, { text, caret: start }], redo: [] };
      shown.current = { text: next.text, caret: normalCaret(next.text, next.caret - 1) };
      nextCaret.current = selection(shown.current, "normal");
      setMode("normal");
    }
    edit(next.text, next.caret);
  }

  /** Keeps the caret and the selection edges out of labels. */
  function onSelect(e: SyntheticEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const m = engineMode();
    if (m !== "insert") {
      // A click in normal mode leaves a bare caret: show the block under it.
      if (m === "normal" && el.selectionStart === el.selectionEnd) {
        shown.current = { text: el.value, caret: normalCaret(el.value, el.selectionStart) };
        const [s, end] = selection(shown.current, "normal");
        if (s !== el.selectionStart || end !== el.selectionEnd) el.setSelectionRange(s, end);
      }
      return setCaret(el.selectionStart);
    }
    const start = snap(text, held, el.selectionStart);
    const end = snap(text, held, el.selectionEnd);
    if (start !== el.selectionStart || end !== el.selectionEnd) el.setSelectionRange(start, end, el.selectionDirection);
    setCaret(el.selectionStart);
  }

  /** Copy and cut give the pasted text of each label in the selection. */
  function onCopy(e: ClipboardEvent<HTMLTextAreaElement>, cut = false) {
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    if (!spans(text, held).some((s) => s.start < end && s.end > start)) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", copyText(text, held, start, end));
    if (!cut) return;
    const next = replace(text, held, start, end, "");
    nextCaret.current = next.caret;
    edit(next.text, next.caret);
  }

  function onDrop(e: DragEvent) {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    addImages(e.dataTransfer.files);
  }

  function change(patch: Partial<Settings>) {
    if (live) run(live.addr, "set", patch);
    else setEdits({ ...edits, ...patch });
  }


  function mention() {
    const head = text.slice(0, caret);
    const next = head + (head && !/\s$/.test(head) ? " @" : "@");
    nextCaret.current = next.length;
    edit(next + text.slice(caret), next.length);
    box.current?.focus();
  }

  const harnesses = ((taskNode?.actions.find((a) => a.name === "start-session")?.args as any)?.properties?.harness?.enum ?? [draft.harness]) as string[];
  const running = !!live && ["running", "waiting"].includes(String(f.status));
  const empty = !text.trim() && !images.length && !files.length;
  // A disabled button ignores the pointer, which would hide the title that says why it is.
  const sendClass = cn("size-7 rounded-full", reading > 0 && "disabled:pointer-events-auto");
  const targetTitle = target ? (sessions.find((s) => s.addr === target)?.title ?? target) : "New session";

  return (
    <div
      className="mx-3 mt-1 mb-3 shrink-0 rounded-2xl border bg-card shadow-sm transition-[border-color,box-shadow] focus-within:border-ring/50 focus-within:ring-[3px] focus-within:ring-ring/15"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      {open && (
        <div ref={list} role="listbox" className="max-h-56 overflow-auto border-b p-1">
          {items.map((item, i) => (
            <div
              key={item.label + item.group}
              role="option"
              aria-selected={i === index}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(item);
              }}
              className={cn("flex items-center gap-2 rounded-lg px-2 py-1", i === index && "bg-accent")}
            >
              <b className="shrink-0 font-mono text-[12px] font-medium text-primary">{item.label}</b>
              <span className="truncate text-[12px] text-muted-foreground">{item.detail ?? item.group}</span>
            </div>
          ))}
          {items.length === 0 && (
            <p className="px-2 py-1 text-[12px] text-muted-foreground">
              {open.char === "/" && !caps ? "Loading commands…" : open.char === "@" && !worktree ? "Loading files…" : "No match"}
            </p>
          )}
        </div>
      )}
      {armed && !target && !create && (
        <div className="flex px-3 pt-2">
          <span className="flex h-6 items-center gap-1.5 rounded-full border bg-muted/50 pr-1 pl-2 text-[11px]" title="Your message starts this workflow's first step">
            ⟳ {armed.workflow}
            <AutopilotSwitch on={armed.autopilot} onToggle={() => arm(task, { ...armed, autopilot: !armed.autopilot })} />
            <button title="Don't run this workflow" onClick={() => arm(task, null)} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
              <X className="size-3" />
            </button>
          </span>
        </div>
      )}
      <textarea
        ref={box}
        rows={1}
        value={text}
        aria-label="Message"
        placeholder={
          create
            ? "Describe the task — sending creates it and starts the agent"
            : target
              ? "Message the agent — / for skills, @ for files"
              : "Describe the task for a new session — / for skills, @ for files"
        }
        onChange={(e) => edit(e.target.value, e.target.selectionStart)}
        onSelect={onSelect}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={() => setMode("insert")}
        onPaste={onPaste}
        onCopy={(e) => onCopy(e)}
        onCut={(e) => onCopy(e, true)}
        className="block max-h-60 min-h-11 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 leading-relaxed outline-none placeholder:text-muted-foreground/70"
      />
      {(images.length > 0 || files.length > 0 || tiles.some((b) => b.length > 0)) && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-1 pb-1">
          {images.map((img, i) => (
            <span key={i} className="group relative">
              <img src={`data:${img.mediaType};base64,${img.data}`} alt={img.name} title={img.name} className="size-12 rounded-lg border object-cover" />
              <button
                title="Remove"
                onClick={() => setImages(images.filter((_, j) => j !== i))}
                className="absolute -top-1.5 -right-1.5 hidden size-4 items-center justify-center rounded-full border bg-background group-hover:flex labelling:flex"
              >
                <X className="size-2.5" />
              </button>
            </span>
          ))}
          {tiles.flat().map((name, i) => (
            <span key={`reading-${i}`} title={`Reading ${name}…`} className="flex size-12 items-center justify-center rounded-lg border bg-muted/50">
              <Spinner className="size-4" />
            </span>
          ))}
          {files.map((p) => (
            <span key={p} title={p} className="flex h-7 items-center gap-1.5 rounded-lg border bg-muted/50 pr-1 pl-2 font-mono text-[11px]">
              <Paperclip className="size-3 text-muted-foreground" />
              {p.split("/").pop()}
              <button title="Remove" onClick={() => setFiles(files.filter((x) => x !== p))} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {error && <p className="px-3.5 pt-1 text-[12px] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center gap-0.5 px-2 pt-1 pb-2">
        <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" title="Attach images" onClick={() => picker.current?.click()}>
          <ImagePlus className="size-4" />
        </Button>
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addImages(e.target.files);
            e.target.value = "";
          }}
        />
        {!create && (
          <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" title="Mention a file or artifact (@)" onClick={mention}>
            <AtSign className="size-4" />
          </Button>
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        <ModelControl settings={settings} models={caps?.models ?? []} harnesses={target ? [] : harnesses} onChange={change} />
        {taskNode && !create && (
          <BranchChip task={taskNode} fresh={target ? null : fresh} onFresh={setFresh} onOpen={openIn} />
        )}
        <span className="ml-auto flex items-center gap-1">
          {vimMode !== "insert" && (
            <span className="px-1.5 font-mono text-[10px] font-medium tracking-wide text-muted-foreground" aria-live="polite">
              {modeLabel[vimMode]}
            </span>
          )}
          {!create && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title="Send to"
                  className="flex h-7 max-w-44 items-center gap-1 rounded-md px-2 text-[12px] text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-accent"
                >
                  <span className="truncate">{targetTitle}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top">
                <DropdownMenuRadioGroup value={target ?? ""} onValueChange={(v) => setTarget(v || null)}>
                  {sessions.map((s) => (
                    <DropdownMenuRadioItem key={s.addr} value={s.addr}>
                      {s.title}
                    </DropdownMenuRadioItem>
                  ))}
                  <DropdownMenuRadioItem value="">New session</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {running && (
            <Button variant="outline" size="icon-sm" className="size-7 rounded-full" title="Interrupt (Esc Esc)" onClick={interrupt}>
              <Square className="size-3 fill-current" />
            </Button>
          )}
          {running && (
            <Button
              variant="outline"
              size="icon-sm"
              className={sendClass}
              disabled={busy || reading > 0 || empty}
              title={reading ? "Reading image…" : "Send now (⌘⏎)"}
              onClick={() => send(true)}
            >
              <Zap className="size-3.5" />
            </Button>
          )}
          <Button
            size="icon-sm"
            className={sendClass}
            disabled={busy || reading > 0 || empty}
            title={reading ? "Reading image…" : target ? "Send (⏎)" : create ? "Start task (⏎)" : "Start session (⏎)"}
            onClick={() => send()}
          >
            {busy ? <Spinner className="size-4 text-current" /> : <ArrowUp className="size-4" />}
          </Button>
        </span>
      </div>
    </div>
  );
}
