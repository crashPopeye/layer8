/** What a vim key asks for. */
export type VimCommand = "down" | "up" | "left" | "right" | "top" | "bottom" | "open";

/** The keys typed so far: a first `g` waiting for its second one, and when it was typed. */
export interface VimState {
  pending: "g" | null;
  at: number;
}

/** How long a first `g` waits for the second one, in ms. */
export const gWait = 800;

export const idle: VimState = { pending: null, at: 0 };

const single: Record<string, VimCommand> = { j: "down", k: "up", h: "left", l: "right", G: "bottom", Enter: "open" };

/**
 * The command a key gives after state, and the next state. A key with ⌘, ⌃ or ⌥ gives none and clears the state;
 * ⇧ is allowed, so `G` is ⇧g. `g` then `g` within gWait gives "top"; any other key clears a waiting `g`.
 */
export function vimKey(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">,
  state: VimState,
  now: number,
): { command?: VimCommand; state: VimState } {
  if (e.metaKey || e.ctrlKey || e.altKey) return { state: idle };
  if (e.key === "g") {
    if (state.pending === "g" && now - state.at <= gWait) return { command: "top", state: idle };
    return { state: { pending: "g", at: now } };
  }
  const command = single[e.key];
  return command ? { command, state: idle } : { state: idle };
}
