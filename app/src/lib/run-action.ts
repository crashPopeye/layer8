import { openAction } from "@/components/action-form";
import { newDraft } from "@/dock/Dock";
import { toast } from "@/shell/Toasts";
import type { Addr, Client } from "./types";

interface Archived {
  addr: Addr;
  status: string;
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

/** Runs an action on addr: create-task opens a draft, an action without args runs at once (archive offers Undo), any other opens its form. */
export async function runAction(client: Client, addr: Addr, action: { name: string; args?: unknown }) {
  if (action.name === "create-task") return newDraft(addr);
  if (action.args) return openAction(addr, action.name);
  const [r] = await client.doOps([{ target: addr, action: action.name }]);
  if (!r.ok) return toast("error", r.message ?? `${action.name} failed`);
  if (action.name !== "archive") return;
  const archived = (r.data as { archived?: Archived[] } | undefined)?.archived ?? [];
  const text = archived.length === 1 ? `Archived ${archived[0].addr}` : `Archived ${archived.length} tasks`;
  toast("success", text, archived.length ? { label: "Undo", run: () => unarchive(client, archived) } : undefined);
}
