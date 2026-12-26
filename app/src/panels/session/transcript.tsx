import { Check, ChevronDown, ChevronRight, LoaderCircle, X, Zap } from "lucide-react";
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { editable, overlayOpen } from "@/lib/editable";
import { copyable } from "@/lib/label-targets";
import { inSight, whenInSight } from "@/lib/sight";
import { cn } from "@/lib/utils";
import { Code } from "@/viewers/code";
import { editDiff, toolLabel, toolSummary, type ApprovalItem, type Item, type ToolItem, type WorkItem } from "./model";
import { label, segments, type Paste } from "./paste";

const MarkdownView = lazy(() => import("@/viewers/markdown").then((m) => ({ default: m.MarkdownView })));

/** How the transcript answers an approval card; input replaces the tool's input, as AskUserQuestion's answers do. */
export type Answer = (id: number, action: "allow" | "deny", always?: boolean, input?: unknown) => void;

const kfmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

function Markdown({ text }: { text: string }) {
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
      <MarkdownView text={text} />
    </Suspense>
  );
}

/** The mark that lets a label copy the whole command of a tool call that runs one: toolSummary shows its first line. */
const command = (input: any) => (typeof input?.command === "string" && input.command ? copyable(input.command) : {});

function MiniDiff({ name, input, max }: { name: string; input: unknown; max: number }) {
  const diff = editDiff(name, input);
  if (!diff || !diff.lines.length) return null;
  const shown = diff.lines.slice(0, max);
  return (
    <pre className="my-1 overflow-x-auto rounded-md bg-muted/50 py-1 font-mono text-[11.5px] leading-relaxed">
      {shown.map((l, i) => (
        <span
          key={i}
          className={cn(
            "block px-2",
            l.kind === "add" && "bg-ok/10 text-ok",
            l.kind === "del" && "bg-bad/10 text-bad",
            l.kind === "ctx" && "text-muted-foreground",
          )}
        >
          {l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  "}
          {l.text}
        </span>
      ))}
      {diff.lines.length > max && <span className="block px-2 text-muted-foreground">… {diff.lines.length - max} more lines</span>}
    </pre>
  );
}

function Tool({ item, answer, pending }: { item: ToolItem; answer: Answer; pending: Set<number> }) {
  const [open, setOpen] = useState(false);
  const diff = editDiff(item.name, item.input);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="my-1.5 border-l-2 pl-2.5 font-mono text-[12px]">
      <button className="flex w-full min-w-0 items-center gap-1.5 text-left text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)}>
        <Chevron className="size-3 shrink-0" />
        <b className="shrink-0 font-medium text-foreground">{toolLabel(item.name)}</b>
        <span {...command(item.input)} className="truncate">
          {toolSummary(item.name, item.input)}
        </span>
        {diff && (
          <span className="shrink-0">
            <span className="text-ok">+{diff.added}</span> <span className="text-bad">−{diff.deleted}</span>
          </span>
        )}
        {item.children.length > 0 && <span className="shrink-0">· {item.children.length} steps</span>}
        <span className="ml-auto shrink-0">
          {!item.result ? (
            <LoaderCircle className="size-3 animate-spin" />
          ) : item.result.isError ? (
            <X className="size-3 text-bad" />
          ) : null}
        </span>
      </button>
      {diff && (item.result || open) && <MiniDiff name={item.name} input={item.input} max={open ? 400 : 12} />}
      {open && (
        <div className="mt-1 grid gap-1">
          {!diff && (
            <div className="max-h-60 overflow-auto rounded-md bg-muted/50">
              <Code text={JSON.stringify(item.input, null, 2)} lang="json" />
            </div>
          )}
          {item.children.length > 0 && <Items items={item.children} answer={answer} pending={pending} />}
          {item.result && (
            <pre
              {...(item.result.text && copyable(item.result.text))}
              className={cn("max-h-72 overflow-auto rounded-md bg-muted/50 px-2 py-1 whitespace-pre-wrap select-text", item.result.isError && "text-bad")}
            >
              {item.result.text || "(no output)"}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

interface Question {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

/** What the user picked and typed under Other, keyed by question. */
interface Picks {
  picked: Record<string, string[]>;
  other: Record<string, string>;
}

const chosen = (q: Question, { picked, other }: Picks) => [...(picked[q.question] ?? []), other[q.question]?.trim()].filter(Boolean);

/** Picks an option: a single choice replaces the answer, a multiple one toggles the option. */
function withPick(q: Question, label: string, { picked, other }: Picks): Picks {
  if (!q.multiSelect) return { picked: { ...picked, [q.question]: [label] }, other: { ...other, [q.question]: "" } };
  const cur = picked[q.question] ?? [];
  return { picked: { ...picked, [q.question]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] }, other };
}

/** The message box of form's session tab when it holds the focus and is empty. */
function emptyMessageBox(form: HTMLElement): HTMLElement | null {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement && !el.value && form.closest("[data-session-tab]")?.contains(el) ? el : null;
}

/** Whether nothing more specific than the transcript around form holds the focus. */
const focusIsFree = (form: HTMLElement) => !document.activeElement || document.activeElement.contains(form);

/**
 * AskUserQuestion's questions as a form; submitting hands the agent the answers keyed by question.
 * Keys: 1-9 pick an option, the arrows move, ⏎ confirms and goes on, Esc leaves the Other field.
 */
function Questions({ item, answer }: { item: ApprovalItem; answer: Answer }) {
  const questions: Question[] = item.input?.questions ?? [];
  const [picks, setPicks] = useState<Picks>({ picked: {}, other: {} });
  const form = useRef<HTMLDivElement>(null);
  const write = (q: Question, text: string) =>
    setPicks({ picked: q.multiSelect ? picks.picked : { ...picks.picked, [q.question]: [] }, other: { ...picks.other, [q.question]: text } });
  const submit = (p: Picks) =>
    answer(item.id, "allow", false, { ...item.input, answers: Object.fromEntries(questions.map((q) => [q.question, chosen(q, p).join(", ")])) });

  /** Where the arrows stop: a question's options then its Other field, or those of every question. */
  const stops = (qi?: number) => [...form.current!.querySelectorAll<HTMLElement>(`${qi === undefined ? "" : `[data-question="${qi}"] `}[data-stop]`)];

  /** Focuses a question's picked option, else its recommended one, else its first. */
  const enter = (qi: number, options?: FocusOptions) => {
    const q = questions[qi];
    if (!q) return;
    const index = q.options.findIndex((o) => picks.picked[q.question]?.includes(o.label));
    stops(qi)[index >= 0 ? index : Math.max(0, q.options.findIndex((o) => /\(recommended\)\s*$/i.test(o.label)))]?.focus(options);
  };

  /** ⏎ on a question's stop: takes the option there, unless a multiple choice has its answer, then goes to the next question or submits. */
  const confirm = (qi: number, stop: number) => {
    const q = questions[qi];
    const option = q.options[stop];
    const next = option && !(q.multiSelect && chosen(q, picks).length) ? withPick(q, option.label, picks) : picks;
    setPicks(next);
    if (!chosen(q, next).length) return;
    const to = qi + 1 < questions.length ? qi + 1 : questions.findIndex((x) => !chosen(x, next).length);
    if (to >= 0) enter(to);
    else submit(next);
  };

  /** Runs a key on the form, and says whether it did anything. */
  const press = (e: KeyboardEvent): boolean => {
    const all = stops();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const qi = Number(all[at]?.closest<HTMLElement>("[data-question]")?.dataset.question ?? 0);
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (move) {
      if (at < 0) enter(0);
      else all[Math.min(Math.max(at + move, 0), all.length - 1)].focus();
      return true;
    }
    if (editable(e.target) && e.key === "Escape") {
      enter(qi);
      return true;
    }
    if (e.key === "Enter") {
      // A held ⏎, such as the one that sent a message, must not answer. Answer and Skip act on ⏎ themselves.
      if (e.repeat) return true;
      if (at >= 0) confirm(qi, stops(qi).indexOf(all[at]));
      else if (focusIsFree(form.current!)) enter(0);
      else return false;
      return true;
    }
    const option = !editable(e.target) && /^[1-9]$/.test(e.key) && questions[qi]?.options[Number(e.key) - 1];
    if (!option) return false;
    setPicks(withPick(questions[qi], option.label, picks));
    stops(qi)[Number(e.key) - 1].focus();
    return true;
  };
  const pressNow = useRef(press);
  pressNow.current = press;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = form.current;
      if (!el || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || overlayOpen() || !inSight(el)) return;
      if (!el.contains(document.activeElement) && !focusIsFree(el)) return;
      if (!pressNow.current(e)) return;
      // Before the window's other keys: ⏎ goes to the message box, and Esc there interrupts.
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Takes the focus from an empty message box, and gives it back once answered.
  useLayoutEffect(() => {
    const el = form.current!;
    let from: HTMLElement | null = null;
    whenInSight(el, () => {
      from = emptyMessageBox(el);
      if (!overlayOpen() && (from || focusIsFree(el))) enter(0, { preventScroll: true });
    });
    return () => {
      if (el.contains(document.activeElement)) from?.focus();
    };
  }, []);

  return (
    <div ref={form} className="my-2 grid gap-3 rounded-lg border border-wait/40 bg-wait/5 p-2.5" role="form" aria-label="Questions from the agent">
      {questions.map((q, qi) => (
        <fieldset key={q.question} data-question={qi} className="grid gap-1.5">
          <legend className="mb-1.5">
            {q.header && <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{q.header}</span>}
            <b>{q.question}</b>
          </legend>
          {q.options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              data-stop
              aria-pressed={picks.picked[q.question]?.includes(o.label) ?? false}
              onClick={() => setPicks(withPick(q, o.label, picks))}
              className="flex gap-2 rounded-md border px-2.5 py-1.5 text-left outline-none hover:bg-muted/50 focus:ring-2 focus:ring-ring aria-pressed:border-wait aria-pressed:bg-wait/10"
            >
              {i < 9 && (
                <kbd aria-hidden className="font-mono opacity-70">
                  {i + 1}
                </kbd>
              )}
              <span className="min-w-0">
                <span className="font-medium">{o.label}</span>
                {o.description && <span className="block text-[12px] text-muted-foreground">{o.description}</span>}
              </span>
            </button>
          ))}
          <Input data-stop placeholder="Other…" value={picks.other[q.question] ?? ""} onChange={(e) => write(q, e.target.value)} />
        </fieldset>
      ))}
      <div className="flex gap-1.5">
        <Button size="xs" disabled={!questions.every((q) => chosen(q, picks).length)} onClick={() => submit(picks)}>
          Answer <kbd aria-hidden className="font-mono opacity-70">⏎</kbd>
        </Button>
        <Button size="xs" variant="outline" onClick={() => answer(item.id, "deny")}>
          Skip
        </Button>
      </div>
    </div>
  );
}

function Approval({ item, answer, live }: { item: ApprovalItem; answer: Answer; live: boolean }) {
  const settled = !live || item.decision !== "pending";
  if (!settled && item.tool === "AskUserQuestion") return <Questions item={item} answer={answer} />;
  if (settled) {
    const label = item.decision === "allow" ? (item.always ? "Always allowed" : "Allowed") : item.decision === "deny" ? "Denied" : "Expired";
    return (
      <p className="my-1 flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground">
        {item.decision === "allow" ? <Check className="size-3 text-ok" /> : <X className="size-3 text-bad" />}
        {label} {toolLabel(item.tool)}
      </p>
    );
  }
  return (
    <div className="my-2 rounded-lg border border-wait/40 bg-wait/5 p-2.5" role="alertdialog" aria-label={`Allow ${item.tool}?`}>
      <div className="mb-1.5">
        <b>Allow {toolLabel(item.tool)}?</b> {item.description && <span className="text-muted-foreground">{item.description}</span>}
      </div>
      <code {...command(item.input)} className="block max-h-40 overflow-auto font-mono text-[12px] whitespace-pre-wrap">
        {toolSummary(item.tool, item.input)}
      </code>
      <MiniDiff name={item.tool} input={item.input} max={20} />
      <div className="mt-2 flex gap-1.5">
        <Button size="xs" onClick={() => answer(item.id, "allow")}>
          Allow <kbd className="font-mono opacity-70">A</kbd>
        </Button>
        <Button size="xs" variant="outline" onClick={() => answer(item.id, "allow", true)}>
          Always <kbd className="font-mono opacity-70">⇧A</kbd>
        </Button>
        <Button size="xs" variant="outline" onClick={() => answer(item.id, "deny")}>
          Deny <kbd className="font-mono opacity-70">D</kbd>
        </Button>
      </div>
    </div>
  );
}

/** One sent paste: its label, which opens the pasted text under it. */
function Pasted({ n, text }: { n: number; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        title={open ? "Hide the pasted text" : "Show the pasted text"}
        className="rounded border px-1 font-mono text-[12px] text-muted-foreground hover:text-foreground"
        onClick={() => setOpen(!open)}
      >
        {label(n, text)}
      </button>
      {open && <span className="my-1 block max-h-72 overflow-auto rounded-md border px-2 py-1 whitespace-pre-wrap select-text">{text}</span>}
    </>
  );
}

/** A user message's text, with each paste shown as its label. */
function UserText({ text, pastes }: { text: string; pastes?: Paste[] }) {
  const parts = segments(text, pastes);
  if (!parts.some((p) => "n" in p)) return <p className="whitespace-pre-wrap select-text">{text}</p>;
  return (
    <div className="whitespace-pre-wrap select-text">
      {parts.map((p, i) => ("n" in p ? <Pasted key={i} n={p.n} text={p.text} /> : <span key={i}>{p.text}</span>))}
    </div>
  );
}

function Result({ data }: { data: Record<string, any> }) {
  const u = data.usage ?? {};
  const parts = [
    data.isError ? (data.subtype === "error_during_execution" ? "interrupted" : (data.subtype ?? "error")) : "done",
    data.costUsd != null && `$${Number(data.costUsd).toFixed(2)}`,
    u.input_tokens != null && `${kfmt(u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0))} in`,
    u.output_tokens != null && `${kfmt(u.output_tokens)} out`,
    data.durationMs != null && `${Math.round(data.durationMs / 1000)}s`,
    data.numTurns && `${data.numTurns} turns`,
  ].filter(Boolean);
  return (
    <div className={cn("my-2 border-t pt-1 font-mono text-[11px] text-muted-foreground", data.isError && "text-bad")}>
      {parts.join(" · ")}
      {data.isError && data.result && <p className="whitespace-pre-wrap">{data.result}</p>}
    </div>
  );
}

/** One transcript entry. */
export const ItemView = memo(function ItemView({
  item,
  queued,
  sendNow,
  answer,
  pending,
  about,
  openLauncher,
}: {
  item: Item;
  queued?: boolean;
  sendNow?: (id: string) => void;
  answer: Answer;
  pending: Set<number>;
  about?: string;
  openLauncher?: (addr: string) => void;
}) {
  switch (item.kind) {
    case "user":
      return (
        <div className="my-2 ml-auto w-fit max-w-[85%] rounded-lg bg-muted px-2.5 py-2">
          {item.by?.startsWith("session:") && (
            <button
              className="mb-1 block font-mono text-[11px] text-muted-foreground hover:text-foreground hover:underline"
              title="Open the session that sent this message"
              onClick={() => openLauncher?.(item.by!)}
            >
              from {item.by}
            </button>
          )}
          <UserText text={item.text} pastes={item.pastes} />
          {about && <p className="mt-1 text-[12px] text-muted-foreground">{about}</p>}
          {(item.files?.length || item.images?.length || queued) && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              {item.images?.map((img, i) => (
                <img key={i} src={`data:${img.mediaType};base64,${img.data}`} alt="" className="h-12 rounded border" />
              ))}
              {item.files?.map((f) => (
                <span key={f} className="rounded border px-1.5 font-mono">
                  {f}
                </span>
              ))}
              {queued && <span className="rounded border border-wait/50 px-1.5 text-wait">queued</span>}
              {queued && sendNow && item.id && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-5 text-[11px]"
                  title="Deliver this message now instead of after the running turn"
                  onClick={() => sendNow(item.id!)}
                >
                  <Zap />
                  Send now
                </Button>
              )}
            </div>
          )}
        </div>
      );
    case "text":
      return item.streaming ? (
        <p className="my-1.5 whitespace-pre-wrap select-text">{item.text}</p>
      ) : (
        <div {...copyable(item.text)} className="my-1.5">
          <Markdown text={item.text} />
        </div>
      );
    case "thinking":
      return (
        <details className="my-1 text-[12px] text-muted-foreground">
          <summary className="cursor-default">Thinking{item.streaming && "…"}</summary>
          <p className="border-l-2 pl-2.5 whitespace-pre-wrap italic select-text">{item.text}</p>
        </details>
      );
    case "tool":
      return <Tool item={item} answer={answer} pending={pending} />;
    case "approval":
      return <Approval item={item} answer={answer} live={pending.has(item.id)} />;
    case "result":
      return <Result data={item.data} />;
    case "error":
      return <p className="my-2 rounded-md bg-bad/10 px-2.5 py-1.5 text-bad whitespace-pre-wrap">{item.message}</p>;
  }
});

/** How long a turn took, in its largest whole unit: 34 seconds, 2 minutes, 1 hour. */
export function took(ms: number): string {
  const s = ms / 1000;
  const [n, unit] = s < 60 ? [s, "second"] : s < 3600 ? [s / 60, "minute"] : [s / 3600, "hour"];
  return new Intl.NumberFormat("en", { style: "unit", unit, unitDisplay: "long" }).format(Math.max(1, Math.round(n)));
}

/** A turn's thinking, tool calls and interim text behind one expandable line. */
export function Work({ item, answer, pending }: { item: WorkItem; answer: Answer; pending: Set<number> }) {
  return (
    <details className="group my-1.5 text-[12px] text-muted-foreground">
      <summary className="flex cursor-default list-none items-center gap-1.5 hover:text-foreground">
        <ChevronRight className="size-3 group-open:rotate-90" />
        {item.done ? (item.ms ? `Worked for ${took(item.ms)}` : "Worked") : "Working…"}
        {!item.done && <LoaderCircle className="size-3 animate-spin" />}
      </summary>
      <div className="mt-1 border-l-2 pl-2.5 text-[13px] text-foreground">
        <Items items={item.items} answer={answer} pending={pending} />
      </div>
    </details>
  );
}

/** The background tasks the agent waits for between two turns. */
export function Background({ tasks }: { tasks: string[] }) {
  if (!tasks.length) return null;
  return (
    <p className="my-1.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <LoaderCircle className="size-3 shrink-0 animate-spin" />
      <span className="truncate">Working in the background: {tasks.filter(Boolean).join(", ") || tasks.length}</span>
    </p>
  );
}

/** A list of transcript entries. */
export function Items({ items, answer, pending }: { items: Item[]; answer: Answer; pending: Set<number> }) {
  return items.map((it) => <ItemView key={it.key} item={it} answer={answer} pending={pending} />);
}
