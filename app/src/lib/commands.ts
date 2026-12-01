import { openAction } from "@/components/action-form";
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

/** Opens the new-sub-task form on the focused task. */
export function newSubtask() {
  const task = taskOf(getFocus());
  if (task) openAction(task, "create-subtask");
}
