import { useId, useSyncExternalStore, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useClient } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { toast } from "@/shell/Toasts";

/** Which side of a row a dragged item would land on. */
export type Side = "before" | "after";

/**
 * The before argument of a move that puts dragged on side of target among siblings, in their order:
 * the address it lands in front of, "" for the end, or null when the move changes nothing or is not allowed.
 */
export function moveBefore(siblings: Addr[], dragged: Addr, target: Addr, side: Side): Addr | null {
  if (dragged === target || !siblings.includes(dragged) || !siblings.includes(target)) return null;
  const rest = siblings.filter((a) => a !== dragged);
  const at = rest.indexOf(target) + (side === "after" ? 1 : 0);
  if (at === siblings.indexOf(dragged)) return null;
  return rest[at] ?? "";
}

/** A row drag: the dragged row and its siblings, where the pointer is, and the row it would land by. */
interface Drag {
  source: string;
  addr: Addr;
  title: string;
  siblings: Addr[];
  x: number;
  y: number;
  started: boolean;
  over: { row: string; side: Side; before: Addr } | null;
  move: (before: Addr) => void;
}

let drag: Drag | null = null;
let draggedLately = false;
const subscribers = new Set<() => void>();

function set(next: Drag | null) {
  drag = next;
  subscribers.forEach((s) => s());
}

function subscribe(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** The row under x, y that d may land by, with the side and the before argument of the move. */
function overAt(d: Drag, x: number, y: number): Drag["over"] {
  const row = document.elementFromPoint?.(x, y)?.closest<HTMLElement>("[data-reorder]");
  if (!row) return null;
  const box = row.getBoundingClientRect();
  const side: Side = y < box.top + box.height / 2 ? "before" : "after";
  const before = moveBefore(d.siblings, d.addr, row.dataset.reorder!, side);
  return before === null ? null : { row: row.dataset.reorderRow!, side, before };
}

function onMove(e: globalThis.PointerEvent) {
  if (!drag) return;
  if (!drag.started && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
  if (!drag.started) {
    document.getSelection()?.removeAllRanges();
    document.body.style.userSelect = "none";
  }
  set({ ...drag, started: true, x: e.clientX, y: e.clientY, over: overAt(drag, e.clientX, e.clientY) });
}

function onUp(e: globalThis.PointerEvent) {
  const d = drag;
  if (d?.started) {
    const over = overAt(d, e.clientX, e.clientY);
    if (over) d.move(over.before);
    draggedLately = true;
    setTimeout(() => (draggedLately = false));
  }
  end();
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") end();
}

function end() {
  document.removeEventListener("pointermove", onMove);
  document.removeEventListener("pointerup", onUp);
  document.removeEventListener("pointercancel", end);
  document.removeEventListener("keydown", onKey);
  document.body.style.userSelect = "";
  set(null);
}

/** Reports whether a row drag just ended, so the click that follows it does not open the row. */
export const justDragged = () => draggedLately;

/**
 * Lets a row be dragged with the pointer and dropped on its siblings to move it there.
 * Pointer events, not HTML drag and drop, as the window hands native drags to its file drop.
 */
export function useReorder(addr: Addr, title: string, siblings: Addr[]) {
  const client = useClient();
  const row = useId();
  const d = useSyncExternalStore(subscribe, () => drag);
  const dragging = !!d?.started && d.source === row;
  const side = d?.started && d.over?.row === row ? d.over.side : null;
  const props = {
    "data-reorder": addr,
    "data-reorder-row": row,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !siblings.includes(addr) || (e.target as Element).closest("button, input")) return;
      const move = (before: Addr) =>
        client.doOps([{ target: addr, action: "move", args: { before } }]).then(([r]) => !r.ok && toast("error", r.message ?? "move failed"));
      set({ source: row, addr, title, siblings, x: e.clientX, y: e.clientY, started: false, over: null, move });
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", end);
      document.addEventListener("keydown", onKey);
    },
  };
  const ghost = dragging && d ? <Ghost title={d.title} x={d.x} y={d.y} /> : null;
  return { side, dragging, ghost, props };
}

/** The dragged row's title following the pointer. */
function Ghost({ title, x, y }: { title: string; x: number; y: number }) {
  return createPortal(
    <div
      className="pointer-events-none fixed z-50 max-w-52 truncate rounded-md border bg-popover px-2 py-1 text-[12px] text-popover-foreground shadow-md"
      style={{ left: x + 12, top: y + 8 }}
    >
      {title}
    </div>,
    document.body,
  );
}

/** The line showing where a dragged row would land, at the top or bottom edge of the row under it. */
export function DropLine({ side }: { side: Side }) {
  return <span aria-hidden className={cn("pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-primary", side === "before" ? "-top-px" : "-bottom-px")} />;
}
