import { useEffect, useRef } from "react";
import { match, useKeys, type UiSettings } from "./keymap";
import { useNode } from "./react";
import { isEsc } from "./vim-edit";

// A terminal sends ⌃[ to its shell, and the settings record it as a shortcut.
const keepsKey = ".xterm, [data-records-keys]";

/**
 * Makes ⌃[ act as Escape in the whole window, as in vim, while ui:settings.vimKeys is on (the default): the key is
 * replaced by an Escape on the same target before anything sees it, so no component has to know about it.
 * A window shortcut on the same key wins.
 */
export function useCtrlBracketEscape(): void {
  const node = useNode("ui:settings", 0).node;
  const on = !!node && (node.fields as UiSettings).vimKeys !== false;
  const keys = useRef<Record<string, string>>({});
  keys.current = useKeys();
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || !isEsc(e) || e.isComposing || match(keys.current, e)) return;
      if (e.target instanceof Element && e.target.closest(keepsKey)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on]);
}
