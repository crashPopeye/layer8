/** Says whether a key event's target takes text, so single-key shortcuts must leave it alone. */
export const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Everything a click acts on by its element or role. */
export const interactive = "button, a, summary, [role=button], [role^=menuitem], [role=option], [role=tab], [role=checkbox], [role=switch]";

/** An open dialog or menu. */
export const overlay = "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]";

/** Says whether a dialog or a menu is open, so window keys must leave the keyboard to it. */
export const overlayOpen = () => !!document.querySelector(overlay);
