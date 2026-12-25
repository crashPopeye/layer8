import { useEffect, useRef } from "react";
import { activePane, cycleTab, groupPanes } from "@/dock/Dock";
import { editable, overlayOpen } from "./editable";
import { match, useKeys, type UiSettings } from "./keymap";
import { useNode } from "./react";
import { inSight, whenInSight } from "./sight";
import { idle, vimKey, type VimCommand } from "./vim";

/** How far j and k scroll, in px. */
export const step = 48;

/** Whether a key event may run a vim command: not in a field, not while composing, not already handled, no dialog or menu open. */
export function vimTarget(e: KeyboardEvent): boolean {
  return !e.defaultPrevented && !e.isComposing && !editable(e.target) && !overlayOpen();
}

/** A pane's box on screen. */
export interface PaneRect {
  left: number;
  top: number;
}

/** The indexes of rects in screen order: by left, then by top; lefts within 4 px count as equal. */
export function order(rects: PaneRect[]): number[] {
  return rects.map((_, i) => i).sort((a, b) => (Math.abs(rects[a].left - rects[b].left) > 4 ? rects[a].left - rects[b].left : rects[a].top - rects[b].top));
}

/** Every pane in sight, in screen order: the sidebar tree ([data-nav-pane]) and the shown tab of each visible grid group. */
export function panes(): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>("[data-nav-pane]"), ...groupPanes()].filter(inSight);
  return order(all.map((p) => p.getBoundingClientRect())).map((i) => all[i]);
}

/** The pane that holds the focus, else the dock's active tab, else null. */
export function currentPane(): HTMLElement | null {
  const focused = document.activeElement;
  return panes().find((p) => p.contains(focused)) ?? activePane();
}

const scrolls = (el: HTMLElement) => el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY);

/** The pane's scroller: its [data-nav-scroll] element in sight, else its first element in sight that scrolls, else null. */
export function scrollerOf(pane: Element): HTMLElement | null {
  const marked = [...pane.querySelectorAll<HTMLElement>("[data-nav-scroll]")].find(inSight);
  if (marked) return marked;
  const all = [pane, ...pane.querySelectorAll("*")].filter((el): el is HTMLElement => el instanceof HTMLElement);
  return all.find((el) => scrolls(el) && inSight(el)) ?? null;
}

/** Scrolls the pane: by one step or half of its height down or up, or to its top or bottom. Says whether it did. */
export function scrollPane(pane: Element, command: "down" | "up" | "half-down" | "half-up" | "top" | "bottom"): boolean {
  const el = scrollerOf(pane);
  if (!el) return false;
  // No smooth scrolling, so a held key repeats cleanly.
  if (command === "down") el.scrollTop += step;
  else if (command === "up") el.scrollTop -= step;
  else if (command === "half-down") el.scrollTop += Math.round(el.clientHeight / 2);
  else if (command === "half-up") el.scrollTop -= Math.round(el.clientHeight / 2);
  else el.scrollTop = command === "top" ? 0 : el.scrollHeight;
  return true;
}

// A selected tree row, or the open artifact or file of a list of buttons.
const selected = '[aria-selected="true"], [aria-current]:not([aria-current="false"])';

/** The rows of a pane in sight, in document order. */
export function items(pane: Element): HTMLElement[] {
  return [...pane.querySelectorAll<HTMLElement>("[data-nav-item]")].filter(inSight);
}

/** The index of the row that holds the focus, or -1. */
const focusedRow = (rows: HTMLElement[]) => {
  const row = document.activeElement?.closest("[data-nav-item]");
  return rows.findIndex((r) => r === row);
};

/** The row each pane had the focus on last, so h then l comes back to it. */
const lastRow = new WeakMap<Element, HTMLElement>();

/** Focuses el, first making it focusable by code when it is not. */
function focusOn(el: HTMLElement) {
  if (!el.hasAttribute("tabindex") && el.tabIndex < 0) el.tabIndex = -1;
  el.focus();
}

/**
 * Moves the focus to the next or previous row, or the first or last one, and scrolls it into view (block: "nearest").
 * With no row focused yet, down and up start at the selected row, else the first one. Says whether it moved.
 */
export function moveItem(pane: Element, command: "down" | "up" | "top" | "bottom"): boolean {
  const rows = items(pane);
  if (rows.length === 0) return false;
  const at = focusedRow(rows);
  const last = rows.length - 1;
  let to: number;
  if (command === "top") to = 0;
  else if (command === "bottom") to = last;
  else if (at < 0) to = Math.max(0, rows.findIndex((r) => r.matches(selected)));
  else to = command === "down" ? Math.min(at + 1, last) : Math.max(at - 1, 0);
  if (to === at) return false;
  const row = rows[to];
  focusOn(row);
  row.scrollIntoView?.({ block: "nearest" });
  lastRow.set(pane, row);
  return true;
}

/** Opens the row target is in by clicking it, when it is a row that is not selected and not a native control (button, a, [role=button]), which ⏎ already opens. Says whether it did. */
export function openItem(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const row = target.closest<HTMLElement>("[data-nav-item]");
  // A native control, the row itself or a button in it such as a tree row's chevron, already acts on ⏎.
  if (!row || row.matches(selected) || target.closest("button, a, [role=button]")) return false;
  row.click();
  return true;
}

/** Whether the pane's marked scroller holds the focus, so j and k scroll it even in a pane with rows. */
const inScroller = (pane: Element) => !!document.activeElement?.closest("[data-nav-scroll]") && pane.contains(document.activeElement);

/** Notes the pane's focused row, if any, as the one to come back to. */
function rememberRow(pane: Element) {
  const rows = items(pane);
  const row = rows[focusedRow(rows)];
  if (row) lastRow.set(pane, row);
}

/** Moves the focus into the pane: to its selected row, else its last focused row, else its first row, else its scroller unless that takes text, else the pane itself. */
export function enterPane(pane: HTMLElement): void {
  const rows = items(pane);
  const remembered = lastRow.get(pane);
  const scroller = scrollerOf(pane);
  focusOn(rows.find((r) => r.matches(selected)) ?? (remembered && rows.includes(remembered) ? remembered : rows[0]) ?? (editable(scroller) ? null : scroller) ?? pane);
}

/** Shows the next or previous tab of the current pane's group and moves the focus into it. Says whether there was one. */
export function moveTab(by: 1 | -1): boolean {
  const pane = currentPane();
  if (!pane) return false;
  rememberRow(pane);
  const next = cycleTab(pane, by);
  if (!next) return false;
  // A tab comes in sight only in the frame after it is shown; by then another key may have moved on from it.
  whenInSight(next, () => activePane() === next && enterPane(next));
  return true;
}

/** Moves the focus to the pane left or right of the current one, if any. Says whether it moved. */
export function movePane(dir: "left" | "right"): boolean {
  // A hidden sidebar or column has no size: it is not a pane to go to.
  const all = panes().filter((p) => {
    const r = p.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  const focused = document.activeElement;
  const from = all.find((p) => p.contains(focused)) ?? activePane();
  const at = from ? all.indexOf(from) : -1;
  if (at < 0) return false;
  const to = all[dir === "left" ? at - 1 : at + 1];
  if (!to) return false;
  rememberRow(all[at]);
  enterPane(to);
  return true;
}

/** Runs command on pane, and says whether it did anything. */
function runCommand(pane: Element, command: VimCommand, target: EventTarget | null): boolean {
  switch (command) {
    case "down":
    case "up":
    case "top":
    case "bottom":
      return items(pane).length > 0 && !inScroller(pane) ? moveItem(pane, command) : scrollPane(pane, command);
    case "half-down":
    case "half-up":
      return scrollPane(pane, command);
    case "left":
    case "right":
      return movePane(command);
    case "previous-tab":
      return moveTab(-1);
    case "next-tab":
      return moveTab(1);
    case "open":
      return openItem(target);
  }
}

/** Listens for vim keys on the window while ui:settings.vimKeys is on (the default). A window shortcut on the same key wins. */
export function useVimKeys(): void {
  const node = useNode("ui:settings", 0).node;
  const on = !!node && (node.fields as UiSettings).vimKeys !== false;
  // Read through a ref: a new object each render must not start the effect again and lose a waiting g.
  const keys = useRef<Record<string, string>>({});
  keys.current = useKeys();
  useEffect(() => {
    if (!on) return;
    let state = idle;
    const onKey = (e: KeyboardEvent) => {
      if (!vimTarget(e)) return;
      if (match(keys.current, e)) {
        state = idle;
        return;
      }
      const r = vimKey(e, state, performance.now());
      state = r.state;
      if (!r.command) return;
      const pane = currentPane();
      if (pane && runCommand(pane, r.command, e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
}
