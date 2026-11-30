import { applyPreset, openPanel, show } from "@/dock/Dock";
import type { Slot } from "@/dock/registry";
import type { Client, UiCommand } from "./types";

/** Applies a window command from a `ui` event, looking up a session's or terminal's task before showing it. */
export function applyUi(cmd: UiCommand, client: Client) {
  if (cmd.verb === "open-panel" && typeof cmd.panel === "string") openPanel(cmd.panel, cmd.position as Slot | undefined);
  if (cmd.verb === "preset" && typeof cmd.name === "string") applyPreset(cmd.name, cmd.layout);
  if (cmd.verb !== "focus" || typeof cmd.addr !== "string") return;
  const addr = cmd.addr;
  if (!/^(session|terminal):/.test(addr)) return show(addr);
  client.getNode(addr, 0).then((n) => show(addr, n.fields?.task as string), () => {});
}
