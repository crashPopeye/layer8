import { ChevronRight, Columns2, GitCompare, MessageSquare, RefreshCw, Rows2 } from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import { commentsOf, type Comment } from "@/comments/model";
import { CommentBox, CommentButton, CommentList, SendComments, useCShortcut } from "@/comments/ui";
import { openDiff } from "@/dock/Dock";
import { taskOf, useFocus } from "@/lib/focus";
import { useAction, useClient, useNode } from "@/lib/react";
import { inSight } from "@/lib/sight";
import type { Addr, Node as L8Node } from "@/lib/types";
import { cn } from "@/lib/utils";
import { languageOf } from "@/viewers/kind";
import { cached, highlight, type Token, type Tokens } from "./highlight";
import {
  diffPath,
  endsOn,
  fileId,
  keepFiles,
  linesOf,
  paint,
  placeOf,
  quoteOf,
  sign,
  spansOf,
  splitRows,
  statusLetter,
  textOf,
  type Diff,
  type DiffFile,
  type DiffMode,
  type Line,
  type Place,
  type Span,
} from "./model";
import { readSelection } from "./selection";
import { changesIn } from "./words";

/** The focused task's changed files with their line counts; a click opens the diff tab at that file. */
export function ChangesList() {
  const task = taskOf(useFocus());
  if (!task) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
        <GitCompare className="size-5" />
        <p>Focus a task to see its changes.</p>
      </div>
    );
  }
  return <FileList key={task} addr={task} />;
}

function FileList({ addr }: { addr: Addr }) {
  const { node } = useNode(addr, 0);
  const { diff, error } = useDiff(addr, "all", gitStamp(node?.fields), 0);
  return (
    <div className="h-full overflow-auto py-1">
      <Button variant="ghost" size="xs" className="mx-1.5 mb-1" onClick={() => openDiff(addr)}>
        <GitCompare />
        Open diff
        {diff && (
          <span className="font-mono text-[11px]">
            <span className="text-ok">+{diff.added}</span> <span className="text-bad">−{diff.deleted}</span>
          </span>
        )}
      </Button>
      {error && <p className="px-2 text-bad">{error}</p>}
      {!diff && !error && <Loading />}
      {diff?.files.length === 0 && <p className="px-2 text-muted-foreground">No changes.</p>}
      {diff?.files.map((f) => (
        <button
          key={f.path}
          data-nav-item
          tabIndex={-1}
          className="flex w-full items-center gap-2 px-2 py-0.5 text-left font-mono text-[11px] hover:bg-muted outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onClick={() => openDiff(addr, f.path)}
        >
          <span className={statusTone[f.status]}>{statusLetter[f.status]}</span>
          <span className="truncate">{f.path}</span>
          <span className="ml-auto text-ok">+{f.added}</span>
          <span className="text-bad">−{f.deleted}</span>
        </button>
      ))}
    </div>
  );
}

/** What the task node says about its worktree: it changes only when the diff may have. */
function gitStamp(fields: Record<string, unknown> | undefined): string {
  const f = fields as { git?: { head?: string; changed?: number }; changes?: unknown } | undefined;
  return JSON.stringify([f?.git?.head, f?.git?.changed, f?.changes]);
}

/** Reads a task's diff in a mode, again whenever its git stamp or reload changes. */
function useDiff(addr: Addr, mode: DiffMode, stamp: string, reload: number) {
  const client = useClient();
  const [diff, setDiff] = useState<Diff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    client
      .getJSON<Diff>(diffPath(addr, mode))
      .then(
        (d) => live && (setDiff((previous) => keepFiles(previous, d)), setError(null)),
        (e: Error) => live && setError(e.message),
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [client, addr, mode, stamp, reload]);
  return { diff, error, loading };
}

const modes: [DiffMode, string][] = [
  ["all", "All"],
  ["uncommitted", "Uncommitted"],
  ["committed", "Committed"],
];

/** A task's diff against its base with line comments, Commit, Push and Open PR; scrolled to file whenever at changes. */
export function Changes({ addr, file, at }: { addr: Addr; file?: string; at?: number }) {
  const client = useClient();
  const { node } = useNode(addr, 0);
  const action = useAction(addr);
  const [mode, setMode] = useState<DiffMode>("all");
  const [split, setSplit] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<Place | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // Other tasks' tabs stay in the page with their own changes, so a file's section is looked up in this one.
  const section = (path: string) => [...(body.current?.querySelectorAll("section[id]") ?? [])].find((s) => s.id === fileId(path));
  const comments = useCommentsByPath(node);
  const saveComment = useCallback(
    async (d: Place, text: string) => {
      const r = await client.doOps([{ target: addr, action: "add-comment", args: { ...d, body: text } }]);
      if (r[0].ok) setDraft(null);
    },
    [client, addr],
  );

  const { diff, error, loading } = useDiff(addr, mode, gitStamp(node?.fields), reload);
  const { button, setButton } = useSelectionButton(page, diff);
  const commentOnSelection = () => {
    const selected = page.current && diff && readSelection(page.current, diff.files);
    setButton(null);
    if (!selected) return;
    getSelection()?.removeAllRanges();
    setDraft(selected.place);
  };
  useCShortcut(!draft, commentOnSelection, body);
  const outside = useMemo(() => (diff ? outsideOf(diff, comments) : noComments), [diff, comments]);
  const loaded = !!diff;
  const [target, setTarget] = useState({ path: "", visit: 0 });
  const goTo = (path: string) => setTarget((t) => ({ path, visit: t.visit + 1 }));
  useEffect(() => {
    if (file) goTo(file);
  }, [file, at]);
  useEffect(() => {
    if (target.path && loaded) section(target.path)?.scrollIntoView({ block: "start" });
  }, [target, loaded]);

  const can = (name: string) => node?.actions.some((a) => a.name === name) ?? false;
  async function commit() {
    if ((await action.run("commit", { message })).ok) setMessage("");
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        {modes.map(([m, label]) => (
          <Button key={m} size="xs" variant={mode === m ? "secondary" : "ghost"} onClick={() => setMode(m)}>
            {label}
          </Button>
        ))}
        {diff && (
          <span className="ml-auto font-mono text-[11px]">
            <span className="text-ok">+{diff.added}</span> <span className="text-bad">−{diff.deleted}</span>
          </span>
        )}
        <Button variant="ghost" size="icon-xs" className={cn(!diff && "ml-auto")} title={split ? "Unified" : "Side by side"} onClick={() => setSplit(!split)}>
          {split ? <Rows2 /> : <Columns2 />}
        </Button>
        <Button variant="ghost" size="icon-xs" title="Refresh" disabled={loading} onClick={() => setReload(reload + 1)}>
          {loading ? <Spinner className="text-current" /> : <RefreshCw />}
        </Button>
      </div>
      <div ref={body} data-nav-scroll tabIndex={-1} className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring">
        {error && <p className="p-2 text-bad">{error}</p>}
        {!diff && !error && <Loading className="p-2" />}
        {diff?.files.length === 0 && <p className="p-2 text-muted-foreground">No changes.</p>}
        {diff && diff.files.length > 0 && (
          <ul className="border-b py-1">
            {diff.files.map((f) => (
              <li key={f.path}>
                <button
                  className="flex w-full items-center gap-2 px-2 py-0.5 text-left font-mono text-[11px] hover:bg-muted"
                  onClick={() => goTo(f.path)}
                >
                  <span className={statusTone[f.status]}>{statusLetter[f.status]}</span>
                  <span className="truncate">{f.path}</span>
                  <span className="ml-auto text-ok">+{f.added}</span>
                  <span className="text-bad">−{f.deleted}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {outside.length > 0 && (
          <div className="flex flex-col gap-1.5 border-b p-2">
            <p className="text-muted-foreground">Not in this diff</p>
            <CommentList comments={outside} />
          </div>
        )}
        <div ref={page} className="relative" onMouseDown={lockColumn}>
          {diff?.files.map((f) => (
            <FileDiff
              key={f.path}
              file={f}
              split={split}
              reveal={target.path === f.path ? target.visit : 0}
              comments={comments.get(f.path) ?? noComments}
              draft={draft?.path === f.path ? draft : null}
              setDraft={setDraft}
              saveComment={saveComment}
            />
          ))}
          {button && !draft && <CommentButton style={button} onClick={commentOnSelection} />}
        </div>
      </div>
      <div className="flex flex-col gap-1.5 border-t p-2">
        <SendComments task={addr} />
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Commit message"
          rows={2}
          className="resize-none rounded-md border bg-input/30 px-2 py-1 outline-none select-text focus-visible:ring-2 focus-visible:ring-ring/50"
        />
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" disabled={!can("commit") || !message.trim() || !!action.busy} onClick={commit}>
            {action.busy === "commit" && <Spinner className="text-current" />}
            Commit
          </Button>
          <Button size="sm" variant="outline" disabled={!can("push") || !!action.busy} onClick={() => action.run("push")}>
            {action.busy === "push" && <Spinner className="text-current" />}
            Push
          </Button>
          <Button size="sm" className="ml-auto" disabled={!can("open-pr") || !!action.busy} onClick={() => action.run("open-pr")}>
            {action.busy === "open-pr" && <Spinner className="text-current" />}
            Open PR
          </Button>
        </div>
        {!action.busy && action.result && (
          <p className={cn("select-text", action.result.ok ? "text-muted-foreground" : "text-bad")}>{action.result.message}</p>
        )}
      </div>
    </div>
  );
}

const statusTone: Record<DiffFile["status"], string> = {
  added: "text-ok",
  deleted: "text-bad",
  modified: "text-wait",
  renamed: "text-primary",
};

const lineTone: Record<Line["kind"], string> = { add: "bg-ok/10", del: "bg-bad/10", ctx: "" };
const buttonWidth = 110;

/** Where to float the Comment button while code of the diff in page is selected. */
function useSelectionButton(page: RefObject<HTMLDivElement | null>, diff: Diff | null) {
  const [button, setButton] = useState<CSSProperties | null>(null);
  useEffect(() => {
    const place = () => {
      if (!page.current || !diff || !inSight(page.current)) return;
      const selected = readSelection(page.current, diff.files);
      const frame = page.current.getBoundingClientRect();
      setButton(
        selected && {
          top: selected.rect.bottom - frame.top + 4,
          left: Math.max(0, Math.min(selected.rect.left - frame.left, frame.width - buttonWidth)),
        },
      );
    };
    let timer = 0;
    const later = () => {
      clearTimeout(timer);
      timer = window.setTimeout(place, 0);
    };
    const onKeyUp = (e: KeyboardEvent) => (e.shiftKey || e.key === "Shift") && later();
    document.addEventListener("mouseup", later);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mouseup", later);
      document.removeEventListener("keyup", onKeyUp);
    };
  }, [page, diff]);
  return { button, setButton };
}

/** Keeps a side-by-side selection in the column it starts in. */
function lockColumn(e: MouseEvent<HTMLElement>) {
  e.currentTarget.dataset.select = (e.target as Element).closest<HTMLElement>("[data-col]")?.dataset.col ?? "";
}

/** The comments that end on no line of the diff. */
function outsideOf(diff: Diff, comments: Map<string, Comment[]>): Comment[] {
  const files = new Map(diff.files.map((f) => [f.path, f]));
  const shown = (c: Comment) => files.get(c.path)?.hunks.some((h) => h.lines.some((l) => endsOn(l, c)));
  return [...comments.values()].flat().filter((c) => !shown(c));
}

/** The comments of one file and the draft when it is in that file. */
interface Threads {
  comments: Comment[];
  draft: Place | null;
  setDraft: (d: Place | null) => void;
  saveComment: (d: Place, body: string) => Promise<void>;
}

const noComments: Comment[] = [];
const noSpans = new Map<Line, Span[]>();

/** The diff comments of a node by file path, the same map until one of them changes. */
function useCommentsByPath(node: L8Node | null): Map<string, Comment[]> {
  const json = JSON.stringify(commentsOf(node).filter((c) => c.target === "diff"));
  return useMemo(() => {
    const byPath = new Map<string, Comment[]>();
    for (const c of JSON.parse(json) as Comment[]) byPath.set(c.path, [...(byPath.get(c.path) ?? []), c]);
    return byPath;
  }, [json]);
}

/** The row under a row of lines: the comments ending on them and the draft, if it ends there. */
function threadRows(lines: Line[], t: Threads, cols: number): ReactNode {
  const endsHere = (p: Comment | Place) => lines.some((l) => endsOn(l, p));
  const list = t.comments.filter(endsHere);
  const d = t.draft && endsHere(t.draft) ? t.draft : null;
  if (!list.length && !d) return null;
  return (
    <tr>
      <td colSpan={cols} className="border-y bg-muted/30 p-1.5 font-sans text-[12px] whitespace-normal">
        <CommentList comments={list} />
        {d && <CommentBox className={cn(list.length > 0 && "mt-1.5")} quote={d.quote} onSave={(body) => t.saveComment(d, body)} onCancel={() => t.setDraft(null)} />}
      </td>
    </tr>
  );
}

const collapsedOver = 1500;
const rowHeight = 20;

/** Whether an element has come near the visible part of the diff. */
function useNear(ref: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
      root: ref.current.closest("[data-nav-scroll]"),
      rootMargin: "800px",
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, near]);
  return near;
}

/** The tokens of a file's lines, highlighted once wanted. */
function useTokens(file: DiffFile, wanted: boolean): Tokens {
  const lang = languageOf(file.path);
  const known = useMemo(() => cached(file, lang), [file, lang]);
  const [done, setDone] = useState<{ file: DiffFile; tokens: Tokens } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    highlight(file, lang).then(
      (tokens) => live && setDone({ file, tokens }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [file, lang, wanted]);
  return done?.file === file ? done.tokens : known;
}

const hasLines = (c: Comment): c is Comment & Place => !!c.line;

/** The spans to underline on each line some place covers; none on a line whose code is no longer what was quoted. */
function marksIn(file: DiffFile, places: Place[]): Map<Line, Span[]> {
  const marks = new Map<Line, Span[]>();
  for (const p of places) {
    const lines = linesOf(file, p);
    const exact = !!p.col && quoteOf(lines, p) === p.quote;
    const spans = spansOf(lines, p);
    lines.forEach((l, i) => marks.set(l, [...(marks.get(l) ?? []), ...(exact ? [{ ...spans[i], className: "commented-text" }] : [])]));
  }
  return marks;
}

interface FileDiffProps extends Threads {
  file: DiffFile;
  split: boolean;
  /** Expands the file each time it changes to another number than 0. */
  reveal: number;
}

/** One file of the diff under a header that collapses it. */
const FileDiff = memo(function FileDiff({ file, split, reveal, ...threads }: FileDiffProps) {
  const section = useRef<HTMLElement>(null);
  const lineCount = file.hunks.reduce((n, h) => n + h.lines.length, 0);
  const large = lineCount > collapsedOver;
  const [collapsed, setCollapsed] = useState(large && !reveal);
  const [revealed, setRevealed] = useState(reveal);
  if (reveal !== revealed) {
    setRevealed(reveal);
    if (reveal) setCollapsed(false);
  }
  const near = useNear(section);
  const wanted = near && !collapsed;
  const tokens = useTokens(file, wanted);
  const changes = useMemo(() => (wanted ? changesIn(file) : noSpans), [file, wanted]);
  const { comments, draft } = threads;
  const unresolved = useMemo(() => comments.filter((c) => c.status !== "resolved"), [comments]);
  const marks = useMemo(() => marksIn(file, [...unresolved.filter(hasLines), ...(draft ? [draft] : [])]), [file, unresolved, draft]);
  const indexes = useMemo(() => new Map(file.hunks.flatMap((h) => h.lines).map((l, i) => [l, i])), [file]);
  const rows = split ? file.hunks.reduce((n, h) => n + splitRows(h.lines).length, 0) : lineCount;
  const height = collapsed ? 2 * rowHeight : (rows + file.hunks.length + 1) * rowHeight;

  const draftLine = (l: Line) => threads.setDraft(placeOf(file.path, [l], 0, textOf(l).length));
  const num = (n: number | undefined, l?: Line, column?: Column) => (
    <Num n={n} column={column} marked={!!l && marks.has(l)} onClick={l && (() => draftLine(l))} />
  );
  const spans = (l: Line) => [...(changes.get(l) ?? []), ...(marks.get(l) ?? [])];
  const code = (l?: Line, column?: Column) => (
    <Code line={l} index={l && indexes.get(l)} tokens={l && tokens.get(l)} spans={l && spans(l)} column={column} />
  );
  return (
    <section
      ref={section}
      id={fileId(file.path)}
      className="border-b"
      style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${height}px` }}
    >
      <header className="sticky top-0 z-10 border-b bg-card font-mono text-[11px]">
        <button
          aria-expanded={!collapsed}
          className="flex w-full items-center gap-2 px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => setCollapsed(!collapsed)}
        >
          <ChevronRight className={cn("size-3 shrink-0 text-muted-foreground", !collapsed && "rotate-90")} />
          <span className={statusTone[file.status]}>{statusLetter[file.status]}</span>
          <span className="truncate">{file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}</span>
          {collapsed && unresolved.length > 0 && (
            <span className="flex shrink-0 items-center gap-1 text-primary" title="Unresolved comments">
              <MessageSquare className="size-3" />
              {unresolved.length}
            </span>
          )}
          <span className="ml-auto text-ok">+{file.added}</span>
          <span className="text-bad">−{file.deleted}</span>
        </button>
      </header>
      {collapsed ? (
        large && (
          <Button variant="ghost" size="xs" className="m-1" onClick={() => setCollapsed(false)}>
            Show diff ({lineCount.toLocaleString("en")} lines)
          </Button>
        )
      ) : file.binary ? (
        <p className="px-2 py-1 text-muted-foreground">Binary file</p>
      ) : (
        <table className="diff w-full table-fixed border-collapse font-mono text-[11.5px] leading-5 select-text">
          <colgroup>
            {(split ? ["w-9", "", "w-9", ""] : ["w-9", "w-9", ""]).map((w, i) => (
              <col key={i} className={w} />
            ))}
          </colgroup>
          <tbody>
            {file.hunks.map((h, i) => (
              <Fragment key={i}>
                <tr>
                  <td colSpan={split ? 4 : 3} className="truncate bg-muted/50 px-2 text-muted-foreground">
                    {h.header}
                  </td>
                </tr>
                {split
                  ? splitRows(h.lines).map((r, j) => (
                      <Fragment key={j}>
                        <tr>
                          {num(r.left?.old, r.left, "left")}
                          {code(r.left, "left")}
                          {num(r.right?.new, r.right, "right")}
                          {code(r.right, "right")}
                        </tr>
                        {threadRows([r.left, r.right].filter((l) => !!l), threads, 4)}
                      </Fragment>
                    ))
                  : h.lines.map((l, j) => (
                      <Fragment key={j}>
                        <tr className={lineTone[l.kind]}>
                          {num(l.old, l)}
                          {num(l.new, l)}
                          {code(l)}
                        </tr>
                        {threadRows([l], threads, 3)}
                      </Fragment>
                    ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
});

type Column = "left" | "right";

function Num({ n, column, marked, onClick }: { n?: number; column?: Column; marked?: boolean; onClick?: () => void }) {
  return (
    <td
      data-col={column}
      title={onClick && "Comment on this line"}
      onClick={onClick}
      className={cn(
        "pr-1.5 text-right align-top text-muted-foreground/60 select-none",
        onClick && "cursor-pointer hover:text-primary",
        marked && "commented font-semibold text-primary",
      )}
    >
      {n || ""}
    </td>
  );
}

/** A line's code cell; in a side-by-side column it carries the tint its row has otherwise. */
function Code({ line, index, tokens, spans = [], column }: { line?: Line; index?: number; tokens?: Token[]; spans?: Span[]; column?: Column }) {
  return (
    <td
      data-col={column}
      className={cn("px-1 align-top break-all whitespace-pre-wrap", !line && "bg-muted/30", line && column && lineTone[line.kind])}
    >
      {line && (
        <>
          <span className="select-none text-muted-foreground">{sign[line.kind]}</span>
          <span className="shiki" data-code={index}>
            {paint(tokens ?? [{ text: textOf(line) }], spans).map((t, i) => (
              <span key={i} style={t.style} className={t.className}>
                {t.text}
              </span>
            ))}
          </span>
        </>
      )}
    </td>
  );
}
