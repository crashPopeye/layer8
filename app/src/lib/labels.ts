/** The letters labels are made of: the home row first; no y, which is kept for copy. */
export const letters = "asdfghjklqwertuiopzxcvbnm";

/** n labels, none a prefix of another, as short as n permits, easy letters first. */
export function labels(n: number): string[] {
  const all = [...letters];
  let out = all;
  while (out.length < n) {
    // Each label replaced by its longer forms makes room for this many more.
    const grown = Math.min(out.length, Math.ceil((n - out.length) / (all.length - 1)));
    out = [...out.slice(0, -grown), ...out.slice(-grown).flatMap((prefix) => all.map((l) => prefix + l))];
  }
  return out.slice(0, n);
}

/** The fields of a keyboard event that step reads. */
export type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat">;

/** What the labels do to their targets. */
export type Mode = "press" | "copy";

/** What a key does: nothing, close the labels, change to copy labels, change the letters typed so far, or pick a target. */
export type Step = { do: "none" } | { do: "close" } | { do: "copy" } | { do: "type"; typed: string } | { do: "pick"; index: number };

/** What a key does while labels show, after the letters typed so far. shown[i] is null when target i is gone or out of sight. */
export function step(e: Key, mode: Mode, typed: string, shown: (string | null)[]): Step {
  const none: Step = { do: "none" };
  if (e.repeat || e.metaKey || e.altKey) return none;
  if (e.ctrlKey) return e.key === "[" ? { do: "close" } : none;
  if (e.key === "Escape") return { do: "close" };
  if (e.key === "Backspace") return typed ? { do: "type", typed: typed.slice(0, -1) } : none;
  if (e.key.length !== 1) return none;
  const letter = e.key.toLowerCase();
  if (letter === "y") return mode === "press" ? { do: "copy" } : none;
  const next = typed + letter;
  const index = shown.indexOf(next);
  if (index >= 0) return { do: "pick", index };
  return shown.some((label) => label?.startsWith(next)) ? { do: "type", typed: next } : none;
}
