/** Says whether a key event's target takes text, so single-key shortcuts must leave it alone. */
export const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
