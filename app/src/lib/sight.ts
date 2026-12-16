/**
 * Whether el is in sight. Hidden dock tabs and the views a task's tab keeps stay mounted: a tab's content is
 * hidden by `visibility`, and a kept view is also `inert`.
 */
export function inSight(el: Element | null | undefined): boolean {
  return !!el?.isConnected && !el.closest("[inert]") && getComputedStyle(el).visibility !== "hidden";
}

/**
 * Runs fn once el comes in sight, trying for a few frames: a newly opened dock tab is shown only in the frame
 * after it mounts, and the browser does not focus an element out of sight. Gives up on an element still out of
 * sight, such as a kept view behind another one.
 */
export function whenInSight(el: Element | null | undefined, fn: () => void, frames = 10) {
  if (!el?.isConnected) return;
  if (inSight(el)) return fn();
  if (frames > 0) requestAnimationFrame(() => whenInSight(el, fn, frames - 1));
}
