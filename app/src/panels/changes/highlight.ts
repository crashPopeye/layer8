import { shikiOptions } from "@/viewers/shiki";
import { textOf, type DiffFile, type Line } from "./model";

export interface Token {
  text: string;
  style?: Record<string, string>;
}

/** The tokens of each highlighted line; a line without any is shown plain. */
export type Tokens = Map<Line, Token[]>;

/** One version of a hunk, old or new, as a single piece of code. */
interface Side {
  key: string;
  text: string;
  lines: Line[];
}

const maxHunkLines = 5000;
const maxCached = 500;
const cache = new Map<string, Token[][]>();

/** The old then the new version of each hunk, so context lines end up with the new one's tokens. */
function sidesOf(file: DiffFile, lang: string): Side[] {
  return file.hunks
    .filter((h) => h.lines.length <= maxHunkLines)
    .flatMap(({ lines }) => [
      lines.some((l) => l.kind === "del") ? lines.filter((l) => l.kind !== "add") : [],
      lines.filter((l) => l.kind !== "del"),
    ])
    .filter((lines) => lines.length > 0)
    .map((lines) => {
      const text = lines.map(textOf).join("\n");
      return { key: `${lang}\0${text}`, text, lines };
    });
}

function assign(tokens: Tokens, side: Side, painted: Token[][]) {
  side.lines.forEach((line, i) => tokens.set(line, painted[i]));
}

function remember(key: string, painted: Token[][]) {
  cache.set(key, painted);
  if (cache.size > maxCached) cache.delete(cache.keys().next().value!);
}

/** The tokens already known for a file. */
export function cached(file: DiffFile, lang: string): Tokens {
  const tokens: Tokens = new Map();
  if (!cache.size) return tokens;
  for (const side of sidesOf(file, lang)) {
    const painted = cache.get(side.key);
    if (painted) assign(tokens, side, painted);
  }
  return tokens;
}

/** Highlights a file's lines, one hunk at a time. */
export async function highlight(file: DiffFile, lang: string): Promise<Tokens> {
  const { bundledLanguages, codeToTokens } = await import("shiki");
  const tokens: Tokens = new Map();
  if (!Object.hasOwn(bundledLanguages, lang)) return tokens;
  for (const side of sidesOf(file, lang)) {
    let painted = cache.get(side.key);
    if (!painted) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const result = await codeToTokens(side.text, { lang: lang as keyof typeof bundledLanguages, ...shikiOptions });
      painted = result.tokens.map((line) => line.map((t) => ({ text: t.content, style: t.htmlStyle })));
      remember(side.key, painted);
    }
    assign(tokens, side, painted);
  }
  return tokens;
}
