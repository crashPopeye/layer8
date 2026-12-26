import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { editable } from "@/lib/editable";
import { match, useKeys, type UiSettings } from "@/lib/keymap";
import { copyText, find, press, spot, type Target } from "@/lib/label-targets";
import { labels, step, type Mode } from "@/lib/labels";
import { useNode } from "@/lib/react";
import { toast } from "./Toasts";

/** The labels that show; targets is null until the render that shows the hover-only buttons is done. */
interface Open {
  mode: Mode;
  typed: string;
  targets: Target[] | null;
  labels: string[];
}

let open: Open | null = null;
const subscribers = new Set<() => void>();

function set(next: Open | null) {
  open = next;
  if (next) document.documentElement.dataset.labels = next.mode;
  else delete document.documentElement.dataset.labels;
  subscribers.forEach((s) => s());
}

const subscribe = (s: () => void) => {
  subscribers.add(s);
  return () => subscribers.delete(s);
};

const show = (mode: Mode) => set({ mode, typed: "", targets: null, labels: [] });
const close = () => open && set(null);

/** Whether press labels show, so what waits for a hover must show too. */
export function useLabelling(): boolean {
  return useSyncExternalStore(subscribe, () => open?.mode === "press");
}

function swallow(e: KeyboardEvent) {
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** Where the targets are now. A hit test walks through every label, which takes 30 ms for 250 of them, so the layer is out of the page meanwhile. */
function spotsOf(targets: Target[]) {
  const layer = document.querySelector<HTMLElement>("[data-label-layer]");
  if (layer) layer.style.display = "none";
  try {
    return targets.map(spot);
  } finally {
    if (layer) layer.style.display = "";
  }
}

/** Copies text and says whether it worked. The write starts at once: WebKit only takes it from the key press itself. */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("success", "Copied");
  } catch (e) {
    toast("error", `Copy failed: ${e instanceof Error ? e.message : e}`);
  }
}

/** Runs a key on the open labels. */
function type(e: KeyboardEvent, { mode, typed, targets, labels }: Open) {
  if (!targets || e.isComposing) return;
  const spots = spotsOf(targets);
  const s = step(e, mode, typed, labels.map((l, i) => (spots[i] ? l : null)));
  if (s.do === "close") close();
  else if (s.do === "type") set({ mode, typed: s.typed, targets, labels });
  else if (s.do === "copy") show("copy");
  else if (s.do === "pick") {
    const { el } = targets[s.index];
    try {
      if (mode === "copy") copy(copyText(el)!);
      else press(el, spots[s.index]!);
    } finally {
      // Not before: closing takes away the buttons that wait for a hover.
      close();
    }
  }
}

/**
 * Keyboard labels, while ui:settings.labelMode is on: the `labels` shortcut (⌘;) anywhere, or f outside a field, puts a
 * label on everything that can be pressed, and typing a label presses it. y, outside a field or while those labels show,
 * puts them on what can be copied from the chat instead. While labels show, no key reaches the rest of the window.
 * Mounted once, first in the window, so its capture listener runs before every other one.
 */
export function Labels() {
  const on = !!(useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.labelMode;
  const keys = useKeys();
  // Read through a ref, so the listeners stay the first ones on the window.
  const now = useRef({ on, keys });
  now.current = { on, keys };
  const shown = useSyncExternalStore(subscribe, () => open);

  useLayoutEffect(() => {
    // The last key went to the labels: while it is held, its repeats must not answer an approval or interrupt.
    let spent = false;
    const onKeyFirst = (e: KeyboardEvent) => {
      const { on, keys } = now.current;
      const own = match(keys, e) === "labels" && !e.repeat;
      if (open) {
        spent = true;
        swallow(e);
        if (own) close();
        else type(e, open);
        return;
      }
      if (spent && e.repeat) return swallow(e);
      spent = false;
      if (!on || !own || e.isComposing || (e.target instanceof Element && e.target.closest("[data-records-keys]"))) return;
      swallow(e);
      show("press");
    };
    const onKey = (e: KeyboardEvent) => {
      const { on, keys } = now.current;
      const mode = ({ f: "press", y: "copy" } as const)[e.key.toLowerCase()];
      if (!on || open || !mode || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.defaultPrevented || e.isComposing || e.repeat || editable(e.target) || match(keys, e)) return;
      e.preventDefault();
      show(mode);
    };
    // A label's own press is not trusted, and must not close the labels before it is done.
    const onPointer = (e: PointerEvent) => e.isTrusted && close();
    window.addEventListener("keydown", onKeyFirst, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKeyFirst, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("blur", close);
      close();
    };
  }, []);

  useLayoutEffect(() => {
    if (!shown || shown.targets) return;
    const targets = find(shown.mode);
    if (targets.length) return set({ ...shown, targets, labels: labels(targets.length) });
    close();
    if (shown.mode === "copy") toast("info", "Nothing to copy in sight");
  }, [shown]);

  return shown?.targets ? createPortal(<Layer typed={shown.typed} targets={shown.targets} labels={shown.labels} />, document.body) : null;
}

/** The labels over the window, each on its target in every frame, also while the window scrolls or streams. */
function Layer({ typed, targets, labels }: { typed: string; targets: Target[]; labels: string[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const typedNow = useRef(typed);
  // Fixed while the labels show: typed letters fade but stay.
  const sizes = useRef<{ w: number; h: number }[] | null>(null);
  typedNow.current = typed;

  const place = useRef(() => {});
  place.current = () => {
    const tags = [...layer.current!.children] as HTMLElement[];
    // Read everything, then write: a write between two reads would lay the window out again for each label.
    sizes.current ??= tags.map((t) => ({ w: t.offsetWidth, h: t.offsetHeight }));
    const spots = spotsOf(targets);
    // Nothing left in sight: labels nobody sees must not keep the keyboard.
    if (!spots.some(Boolean)) return close();
    const placed: { left: number; top: number; w: number; h: number }[] = [];
    const at = spots.map((s, i) => {
      if (!s || !labels[i].startsWith(typedNow.current)) return null;
      const { w, h } = sizes.current![i];
      const box = { left: Math.max(0, Math.min(s.left, innerWidth - w)), top: Math.max(0, Math.min(s.top, innerHeight - h)), w, h };
      // Beside the labels it would cover, such as a chevron's on its row: to their right, or to their left at the window's edge.
      const beside = placed.filter((p) => box.top < p.top + p.h && p.top < box.top + h);
      const clear = (next: (p: (typeof placed)[number]) => number) => {
        let left = box.left;
        const under = () => beside.find((p) => left < p.left + p.w && p.left < left + w);
        for (let p = under(); p; p = under()) left = next(p);
        return left;
      };
      const right = clear((p) => p.left + p.w + 1);
      box.left = right + w <= innerWidth ? right : clear((p) => p.left - w - 1);
      placed.push(box);
      return box;
    });
    tags.forEach((t, i) => {
      const box = at[i];
      const visibility = box ? "visible" : "hidden";
      const transform = box ? `translate(${box.left}px, ${box.top}px)` : t.style.transform;
      if (t.style.visibility !== visibility) t.style.visibility = visibility;
      if (t.style.transform !== transform) t.style.transform = transform;
    });
  };

  useLayoutEffect(() => place.current(), [typed, targets]);
  useEffect(() => {
    let frame = requestAnimationFrame(function next() {
      frame = requestAnimationFrame(next);
      place.current();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={layer} data-label-layer aria-hidden className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {labels.map((l) => (
        <kbd
          key={l}
          style={{ visibility: "hidden" }}
          className="absolute top-0 left-0 rounded-sm border border-primary-foreground/30 bg-primary px-1 font-mono text-[11px] leading-4 font-semibold text-primary-foreground uppercase shadow-md"
        >
          <span className="opacity-50">{l.slice(0, typed.length)}</span>
          {l.slice(typed.length)}
        </kbd>
      ))}
    </div>
  );
}
