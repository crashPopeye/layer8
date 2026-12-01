/** The ids of the segments shown on each side of the status bar, in order; an id on neither side is hidden. */
export interface StatusBarLayout {
  left: string[];
  right: string[];
}

export const defaultLayout: StatusBarLayout = { left: ["hints"], right: ["usage", "sessions", "connection"] };

type Side = keyof StatusBarLayout;

/** The saved layout, or the default when none is saved. */
export function layoutOf(saved?: Partial<StatusBarLayout> | null): StatusBarLayout {
  return saved ? { left: saved.left ?? [], right: saved.right ?? [] } : defaultLayout;
}

function sideOf(l: StatusBarLayout, id: string): Side | null {
  return l.left.includes(id) ? "left" : l.right.includes(id) ? "right" : null;
}

/** Shows a hidden segment at the end of the right side. */
export function show(l: StatusBarLayout, id: string): StatusBarLayout {
  return sideOf(l, id) ? l : { ...l, right: [...l.right, id] };
}

/** Hides a segment. */
export function hide(l: StatusBarLayout, id: string): StatusBarLayout {
  return { left: l.left.filter((i) => i !== id), right: l.right.filter((i) => i !== id) };
}

/** Swaps a segment with its nearest known neighbour in that direction, skipping ids nothing registers. */
export function move(l: StatusBarLayout, id: string, by: -1 | 1, known: Set<string>): StatusBarLayout {
  const side = sideOf(l, id);
  if (!side) return l;
  const ids = [...l[side]];
  const from = ids.indexOf(id);
  let to = from + by;
  while (to >= 0 && to < ids.length && !known.has(ids[to])) to += by;
  if (to < 0 || to >= ids.length) return l;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return { ...l, [side]: ids };
}

/** Moves a segment to the end of the other side. */
export function flip(l: StatusBarLayout, id: string): StatusBarLayout {
  const side = sideOf(l, id);
  if (!side) return l;
  const other: Side = side === "left" ? "right" : "left";
  return { ...hide(l, id), [other]: [...l[other], id] };
}
