import { useSyncExternalStore } from "react";
import { closeTabsOf, newDraft, show } from "@/dock/Dock";
import { openAction } from "@/shell/Palette";
import { toast } from "@/shell/Toasts";
import { fieldsOf } from "./schema";
import type { Addr, Client } from "./types";

const asks = new Set(["set", "set-link"]);

/** Reports whether an action must ask for args before it runs: it has a required one, or running it bare would do nothing or clear something. */
export function needsInput(action: { name: string; args?: unknown }): boolean {
  return asks.has(action.name) || fieldsOf(action.args).some((f) => f.required);
}

interface Archived {
  addr: Addr;
  status: string;
}

let archiving: Addr[] = [];
const subscribers = new Set<() => void>();

function setArchiving(next: Addr[]) {
  archiving = next;
  subscribers.forEach((s) => s());
}

function onArchiving(s: () => void) {
  subscribers.add(s);
  return () => subscribers.delete(s);
}

/** Says whether addr, or a task above it, is being archived, and re-renders when that changes. */
export function useArchiving(addr: Addr): boolean {
  return useSyncExternalStore(onArchiving, () => archiving.some((a) => addr === a || addr.startsWith(`${a}/`)));
}

/** Brings back what archive archived, parent first, each with its previous status. */
async function unarchive(client: Client, archived: Archived[]) {
  for (const a of archived) {
    const ops = [{ target: a.addr, action: "reopen" }, ...(a.status === "done" ? [{ target: a.addr, action: "done" }] : [])];
    for (const op of ops) {
      const [r] = await client.doOps([op]);
      if (!r.ok) return toast("error", r.message ?? `${op.action} failed`);
    }
  }
  toast("success", archived.length === 1 ? `Restored ${archived[0].addr}` : `Restored ${archived.length} tasks`);
}

/** Runs an action on addr: create-task opens a draft, one that needs input asks for it in the palette, any other runs at once with its defaults, showing what it creates (archive offers Undo). */
export async function runAction(client: Client, addr: Addr, action: { name: string; args?: unknown }) {
  if (action.name === "create-task") return newDraft(addr);
  if (needsInput(action)) return openAction(addr, action.name);
  if (action.name === "archive") return archive(client, addr);
  const [r] = await client.doOps([{ target: addr, action: action.name }]);
  if (!r.ok) return toast("error", r.message ?? `${action.name} failed`);
  if (r.addr !== addr) show(r.addr);
}

/** Archives a task, marking it as archiving meanwhile, then closes the tabs of everything archived and offers Undo. */
async function archive(client: Client, addr: Addr) {
  setArchiving([...archiving, addr]);
  const [r] = await client.doOps([{ target: addr, action: "archive" }]).finally(() => setArchiving(archiving.filter((a) => a !== addr)));
  if (!r.ok) return toast("error", r.message ?? "archive failed");
  const archived = (r.data as { archived?: Archived[] } | undefined)?.archived ?? [];
  closeTabsOf(archived.map((a) => a.addr));
  const text = archived.length === 1 ? `Archived ${archived[0].addr}` : `Archived ${archived.length} tasks`;
  toast("success", text, archived.length ? { label: "Undo", run: () => unarchive(client, archived) } : undefined);
}
