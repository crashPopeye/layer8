/** Says whether a key event's target takes text, so single-key shortcuts must leave it alone. */
export const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

const overlay = "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]";

/** Says whether a dialog or a menu is open, so window keys must leave the keyboard to it. */
export const overlayOpen = () => !!document.querySelector(overlay);
