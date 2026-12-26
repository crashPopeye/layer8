import { interactive, overlay } from "./editable";
import type { Mode } from "./labels";
import { inSight } from "./sight";

/** Something a label can press or copy, and the ancestors that clip it, read once when the labels open. */
export interface Target {
  el: HTMLElement;
  clips: Element[];
}

/** Where a target is: the corner its label goes to, and a point where a click hits it. */
export interface Spot {
  left: number;
  top: number;
  x: number;
  y: number;
}

const pressable = `${interactive}, [role=radio], [data-nav-item], input, textarea, select, [contenteditable=true]`;

// A Markdown viewer outside the chat marks its code blocks too.
const copies = ".transcript [data-copy]";

// dockview wraps each tab of ours in a tab of its own, and a terminal is a hidden textarea.
const skipped = ".dv-tab, .xterm *";

/** A target must show at least this much of itself, in px: less is a field hidden for screen readers. */
const minSize = 4;

/** The open dialog or menu that is last in the document, else the document. */
export function scope(): ParentNode {
  return [...document.querySelectorAll(overlay)].at(-1) ?? document;
}

/** The ancestors that cut el off where it overflows them. */
function clipsOf(el: Element): Element[] {
  const clips: Element[] = [];
  let position = getComputedStyle(el).position;
  for (let p = el.parentElement; p && p !== document.body && position !== "fixed"; p = p.parentElement) {
    const style = getComputedStyle(p);
    // An absolute box ignores the ancestors it is not positioned in.
    if (position === "absolute" && style.position === "static") continue;
    if (/auto|scroll|hidden|clip/.test(style.overflow)) clips.push(p);
    position = style.position;
  }
  return clips;
}

/** The part of a target on screen, or null when it is too small to see. */
function visible({ el, clips }: Target) {
  let { left, top, right, bottom } = el.getBoundingClientRect();
  const cut = (box: { left: number; top: number; right: number; bottom: number }) => {
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
    return right - left >= minSize && bottom - top >= minSize;
  };
  const seen = cut({ left: 0, top: 0, right: innerWidth, bottom: innerHeight }) && clips.every((c) => cut(c.getBoundingClientRect()));
  return seen ? { left, top, right, bottom } : null;
}

/** Where the target is now, or null when it is gone, covered, clipped or disabled. */
export function spot(t: Target): Spot | null {
  const { el } = t;
  if (!el.isConnected || el.matches(":disabled, [aria-disabled=true]")) return null;
  const box = visible(t);
  if (!box || !inSight(el)) return null;
  const { left, top, right, bottom } = box;
  const points = [
    [(left + right) / 2, (top + bottom) / 2],
    [left + 2, top + 2],
    [right - 2, top + 2],
    [left + 2, bottom - 2],
    [right - 2, bottom - 2],
  ];
  const hit = points.find(([x, y]) => el.contains(document.elementFromPoint(x, y)));
  return hit ? { left, top, x: hit[0], y: hit[1] } : null;
}

/** What a label can press or copy in sight, in document order. */
export function find(mode: Mode): Target[] {
  return [...scope().querySelectorAll<HTMLElement>(mode === "press" ? pressable : copies)]
    .filter((el) => !el.matches(skipped) && visible({ el, clips: [] }))
    .map((el) => ({ el, clips: clipsOf(el) }))
    .filter(spot);
}

/** Moves the focus where a mouse press on el does: to el, else to its nearest ancestor that takes it, else away. */
function focusFrom(el: HTMLElement) {
  for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
    p.focus({ preventScroll: true });
    if (document.activeElement === p) return;
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** Does what a mouse click at the spot does: menus open on pointerdown, dockview tabs too, completions pick on mousedown, the rest acts on click. */
export function press(el: HTMLElement, { x, y }: Spot): void {
  const init = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: x, clientY: y };
  const pointer = { ...init, pointerId: 1, pointerType: "mouse", isPrimary: true };
  // The press can take el away, and a tab drag waits for the pointerup on the document.
  const release = (e: Event) => (el.isConnected ? el : document).dispatchEvent(e);
  const mouse = el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
  if (mouse && el.isConnected && el.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1, detail: 1 }))) focusFrom(el);
  release(new PointerEvent("pointerup", pointer));
  if (mouse) release(new MouseEvent("mouseup", { ...init, detail: 1 }));
  if (el.isConnected) el.click();
}

const texts = new WeakMap<Element, string>();

/** Props that let a label copy text from an element of the chat: `<div {...copyable(text)}>`. */
export function copyable(text: string): { "data-copy": ""; ref: (el: HTMLElement | null) => void } {
  // A new ref on each render, so React calls it again and the map has the current text.
  return { "data-copy": "", ref: (el) => void (el && texts.set(el, text)) };
}

/** The text a label copies from an element marked with copyable. */
export const copyText = (el: Element): string | undefined => texts.get(el);
