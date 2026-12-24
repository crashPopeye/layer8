import { splitRows, textOf, type DiffFile, type Line, type Span } from "./model";

const maxCells = 40_000;

const wordsOf = (text: string): string[] => text.match(/\w+|\s+|[^\w\s]/gu) ?? [];
const weightOf = (words: string[]) => words.join("").replace(/\s/g, "").length;

/** Which words of each side belong to their longest common subsequence. */
function commonWords(a: string[], b: string[]): { a: boolean[]; b: boolean[] } {
  const width = b.length + 1;
  const longest = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const at = i * width + j;
      longest[at] = a[i] === b[j] ? longest[at + width + 1] + 1 : Math.max(longest[at + width], longest[at + 1]);
    }
  }
  const common = { a: a.map(() => false), b: b.map(() => false) };
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    const at = i * width + j;
    if (a[i] === b[j]) common.a[i++] = common.b[j++] = true;
    else if (longest[at + width] >= longest[at + 1]) i++;
    else j++;
  }
  return common;
}

/** The spans of the words that are not common, joined when nothing or a lone space separates them. */
function changedSpans(words: string[], common: boolean[], className: string): Span[] {
  const spans: Span[] = [];
  let from = 0;
  words.forEach((word, i) => {
    const to = from + word.length;
    const last = spans.at(-1);
    if (!common[i]) {
      if (last && (last.to === from || (last.to === from - 1 && words[i - 1] === " "))) last.to = to;
      else spans.push({ from, to, className });
    }
    from = to;
  });
  return spans;
}

/** The changed parts of a deleted line and the added line that replaces it; none when the lines differ too much. */
export function changedWords(before: string, after: string): { before: Span[]; after: Span[] } {
  const [a, b] = [wordsOf(before), wordsOf(after)];
  const none = { before: [], after: [] };
  if (a.length * b.length > maxCells) return none;
  const common = commonWords(a, b);
  if (3 * weightOf(a.filter((_, i) => common.a[i])) < Math.max(weightOf(a), weightOf(b))) return none;
  return { before: changedSpans(a, common.a, "changed-del"), after: changedSpans(b, common.b, "changed-add") };
}

/** The changed words of each modified line of a file. */
export function changesIn(file: DiffFile): Map<Line, Span[]> {
  const changes = new Map<Line, Span[]>();
  for (const { left, right } of file.hunks.flatMap((h) => splitRows(h.lines))) {
    if (left?.kind !== "del" || right?.kind !== "add") continue;
    const { before, after } = changedWords(textOf(left), textOf(right));
    changes.set(left, before).set(right, after);
  }
  return changes;
}
