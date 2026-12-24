import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { toast } from "@/shell/Toasts";
import { kindOf } from "./content";

const inMenu = ["projects", "workflows"];

/** Says whether a tab's panel may be pinned: tool panels the sidebar menu does not already list. */
export function pinnable(id: string): boolean {
  return !kindOf(id) && !inMenu.includes(id);
}

/** Returns the pinned panel ids and the function that pins or unpins one. */
export function usePins(): { pins: string[]; pin: (id: string, on: boolean) => void } {
  const client = useClient();
  const settings = useNode("ui:settings", 0).node?.fields as UiSettings | undefined;
  const pin = (id: string, on: boolean) =>
    void client.doOps([{ target: "ui:settings", action: "pin-panel", args: { panel: id, on } }]).then(([r]) => !r.ok && toast("error", r.message ?? "pin-panel failed"));
  return { pins: settings?.pinnedPanels ?? [], pin };
}
