import { useEffect } from "react";
import { activePane, groupPanes } from "@/dock/Dock";
import { editable, overlayOpen } from "./editable";
import type { UiSettings } from "./keymap";
import { useNode } from "./react";
import { inSight } from "./sight";
import { idle, vimKey, type VimCommand } from "./vim";

/** How far j and k scroll, in px. */
export const step = 48;

/** Whether a key event may run a vim command: not in a field, not while composing, not already handled, no dialog or menu open. */
export function vimTarget(e: KeyboardEvent): boolean {
  return !e.defaultPrevented && !e.isComposing && !editable(e.target) && !overlayOpen();
}

/** Every pane in sight: the sidebar tree ([data-nav-pane]) and the shown tab of each visible grid group. Not ordered (PR 2 orders them). */
export function panes(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-nav-pane]"), ...groupPanes()].filter(inSight);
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

/** Scrolls the pane: by one step down or up, or to its top or bottom. Says whether it did. */
export function scrollPane(pane: Element, command: "down" | "up" | "top" | "bottom"): boolean {
  const el = scrollerOf(pane);
  if (!el) return false;
  // No smooth scrolling, so a held key repeats cleanly.
  if (command === "down") el.scrollTop += step;
  else if (command === "up") el.scrollTop -= step;
  else el.scrollTop = command === "top" ? 0 : el.scrollHeight;
  return true;
}

/** Runs command on pane, and says whether it did anything. */
function runCommand(pane: Element, command: VimCommand): boolean {
  switch (command) {
    case "down":
    case "up":
    case "top":
    case "bottom":
      return scrollPane(pane, command);
    default:
      return false;
  }
}

/** Listens for vim keys on the window while ui:settings.vimKeys is on (the default). */
export function useVimKeys(): void {
  const node = useNode("ui:settings", 0).node;
  const on = !!node && (node.fields as UiSettings).vimKeys !== false;
  useEffect(() => {
    if (!on) return;
    let state = idle;
    const onKey = (e: KeyboardEvent) => {
      if (!vimTarget(e)) return;
      const r = vimKey(e, state, performance.now());
      state = r.state;
      if (!r.command) return;
      const pane = currentPane();
      if (pane && runCommand(pane, r.command)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);
}
