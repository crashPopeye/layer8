import type { Token } from "./highlight";

/** The JSON of `GET /api/diff`, as `internal/diff` writes it. */
export type DiffMode = "all" | "uncommitted" | "committed";

export interface Line {
  kind: "ctx" | "add" | "del";
  old?: number;
  new?: number;
  text: string;
}

export interface Hunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: Line[];
}

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: "added" | "deleted" | "modified" | "renamed";
  binary?: boolean;
  added: number;
  deleted: number;
  hunks: Hunk[];
}

export interface Diff {
  mode: DiffMode;
  base: string;
  files: DiffFile[];
  added: number;
  deleted: number;
}

/** One row of the side-by-side view: the old line on the left, the new one on the right. */
export interface SplitRow {
  left?: Line;
  right?: Line;
}

/** Pairs a hunk's lines for the side-by-side view: context on both sides, each run of deletions beside the additions that follow it. */
export function splitRows(lines: Line[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let dels: Line[] = [];
  let adds: Line[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) rows.push({ left: dels[i], right: adds[i] });
    dels = [];
    adds = [];
  };
  for (const line of lines) {
    if (line.kind === "add") adds.push(line);
    else if (line.kind === "del") {
      if (adds.length) flush();
      dels.push(line);
    } else {
      flush();
      rows.push({ left: line, right: line });
    }
  }
  flush();
  return rows;
}

/** The sign shown before a line of each kind. */
export const sign: Record<Line["kind"], string> = { add: "+", del: "-", ctx: " " };

/** The id of a file's section in the page. */
export function fileId(path: string): string {
  return `diff-${path}`;
}

/** The one-letter badge of a file's status. */
export const statusLetter: Record<DiffFile["status"], string> = { added: "A", deleted: "D", modified: "M", renamed: "R" };

/** The URL of the focused task's diff. */
export function diffPath(task: string, mode: DiffMode): string {
  return `/api/diff?task=${encodeURIComponent(task)}&mode=${mode}`;
}

/** Where a diff comment hangs: deleted lines by their base line number, every other line by its current one. */
export interface Anchor {
  side: "old" | "new";
  line: number;
}

/** The anchor of a diff line. */
export function anchorOf(l: Line): Anchor {
  return l.kind === "del" ? { side: "old", line: l.old! } : { side: "new", line: l.new! };
}

/** A line's text without the carriage return of a CRLF file. */
export function textOf(l: Line): string {
  return l.text.replace(/\r$/, "");
}

/** The next diff with the previous file objects wherever their content is the same. */
export function keepFiles(previous: Diff | null, next: Diff): Diff {
  const known = new Map(previous?.files.map((f) => [f.path, f]));
  const same = (f: DiffFile) => {
    const old = known.get(f.path);
    return old && JSON.stringify(old) === JSON.stringify(f) ? old : f;
  };
  return { ...next, files: next.files.map(same) };
}

/** A piece of the diff: lines of one side, or every line between two ends when sideEnd is set. */
export interface Place {
  path: string;
  side: "old" | "new";
  line: number;
  sideEnd?: "old" | "new";
  lineEnd: number;
  /** First character on line, counted from 1; absent when whole lines are meant. */
  col?: number;
  /** Last character on lineEnd, included. */
  colEnd?: number;
  quote: string;
}

const numberOn = (l: Line, side?: string) => (side === "old" ? l.old : l.new);

/** Whether a place ends on a line. */
export function endsOn(l: Line, p: Partial<Pick<Place, "side" | "sideEnd" | "lineEnd">>): boolean {
  return !!p.lineEnd && numberOn(l, p.sideEnd ?? p.side) === p.lineEnd;
}

/** The place of consecutive selected lines, from an offset in the first to an offset in the last. */
export function placeOf(path: string, lines: Line[], from: number, to: number): Place {
  const [first, last] = [lines[0], lines[lines.length - 1]];
  const side = (["new", "old"] as const).find((s) => lines.every((l) => numberOn(l, s)));
  const [start, end] = side ? [first, last].map((l) => ({ side, line: numberOn(l, side)! })) : [first, last].map(anchorOf);
  const whole = from === 0 && to === textOf(last).length;
  const place = {
    path,
    ...start,
    lineEnd: end.line,
    ...(!side && { sideEnd: end.side }),
    ...(!whole && { col: from + 1, colEnd: to }),
  };
  return { ...place, quote: quoteOf(lines, place) };
}

/** The file's lines a place covers. */
export function linesOf(file: DiffFile, p: Pick<Place, "side" | "line" | "sideEnd" | "lineEnd">): Line[] {
  const lines = file.hunks.flatMap((h) => h.lines);
  if (!p.sideEnd) return lines.filter((l) => numberOn(l, p.side)! >= p.line && numberOn(l, p.side)! <= p.lineEnd);
  const start = lines.findIndex((l) => numberOn(l, p.side) === p.line);
  const end = lines.findIndex((l) => endsOn(l, p));
  return start < 0 ? [] : lines.slice(start, end + 1);
}

/** The part of each line a place covers. */
export function spansOf(lines: Line[], p: Pick<Place, "col" | "colEnd">): { from: number; to: number }[] {
  return lines.map((l, i) => ({
    from: i === 0 && p.col ? p.col - 1 : 0,
    to: i === lines.length - 1 && p.colEnd ? p.colEnd : textOf(l).length,
  }));
}

/** The text a place quotes. */
export function quoteOf(lines: Line[], p: Pick<Place, "sideEnd" | "col" | "colEnd">): string {
  return spansOf(lines, p)
    .map(({ from, to }, i) => (p.sideEnd ? sign[lines[i].kind] : "") + textOf(lines[i]).slice(from, to))
    .join("\n");
}

/** Characters of a line to style, from an offset up to another. */
export interface Span {
  from: number;
  to: number;
  className: string;
}

/** Cuts tokens at the spans' edges and puts each span's class on the pieces inside it. */
export function paint(tokens: Token[], spans: Span[]): (Token & { className?: string })[] {
  if (!spans.length) return tokens;
  let start = 0;
  return tokens.flatMap((token) => {
    const end = start + token.text.length;
    const inside = spans.flatMap((s) => [s.from, s.to]).filter((at) => at > start && at < end);
    const edges = [...new Set([start, ...inside, end])].sort((a, b) => a - b);
    const pieces = edges.slice(1).map((to, i) => {
      const from = edges[i];
      const names = new Set(spans.filter((s) => s.from <= from && to <= s.to).map((s) => s.className));
      return { ...token, text: token.text.slice(from - start, to - start), ...(names.size && { className: [...names].join(" ") }) };
    });
    start = end;
    return pieces;
  });
}
