import { openAction } from "@/shell/Palette";
import { toast } from "@/shell/Toasts";
import { newDraft } from "@/dock/Dock";
import { crumbTrail } from "./crumbs";
import { getFocus, taskOf } from "./focus";
import type { Client } from "./types";

/** Opens a new-task draft in the focused node's project, else in the first project. */
export async function newTask(client: Client) {
  const projects = (await client.getNode("app", 1)).children.map((c) => c.addr);
  const [top] = await crumbTrail(client.getNode, getFocus()).catch(() => []);
  const project = projects.find((p) => p === top?.addr) ?? projects[0];
  if (project) newDraft(project);
}

/** Opens the focused task's folder, where its artifacts are stored, in the terminal app. */
export async function openTaskFolder(client: Client) {
  const task = taskOf(getFocus());
  if (!task) return;
  const [r] = await client.doOps([{ target: task, action: "open-folder", args: { target: "terminal" } }]);
  if (!r.ok) toast("error", r.message ?? "Could not open the task folder");
}

/** Opens the new-sub-task form on the focused task. */
export function newSubtask() {
  const task = taskOf(getFocus());
  if (task) openAction(task, "create-subtask");
}
