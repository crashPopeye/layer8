/** What a vim key asks for. */
export type VimCommand = "down" | "up" | "half-down" | "half-up" | "left" | "right" | "previous-tab" | "next-tab" | "top" | "bottom" | "open";

/** The keys typed so far: a first `g` waiting for its second one, and when it was typed. */
export interface VimState {
  pending: "g" | null;
  at: number;
}

/** How long a first `g` waits for the second one, in ms. */
export const gWait = 800;

export const idle: VimState = { pending: null, at: 0 };

const single: Record<string, VimCommand> = { j: "down", k: "up", h: "left", l: "right", H: "previous-tab", L: "next-tab", G: "bottom", Enter: "open" };

/** The keys that give a command with ⌃. */
const control: Record<string, VimCommand> = { d: "half-down", u: "half-up" };

/**
 * The command a key gives after state, and the next state. A key with ⌘ or ⌥ gives none, one with ⌃ alone only
 * those of control, and each clears the state; ⇧ without ⌃ is allowed, so `G` is ⇧g. `g` then `g` within
 * gWait gives "top"; any other key clears a waiting `g`.
 */
export function vimKey(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  state: VimState,
  now: number,
): { command?: VimCommand; state: VimState } {
  if (e.metaKey || e.altKey) return { state: idle };
  if (e.ctrlKey) {
    const command = e.shiftKey ? undefined : control[e.key];
    return command ? { command, state: idle } : { state: idle };
  }
  if (e.key === "g") {
    if (state.pending === "g" && now - state.at <= gWait) return { command: "top", state: idle };
    return { state: { pending: "g", at: now } };
  }
  const command = single[e.key];
  return command ? { command, state: idle } : { state: idle };
}
