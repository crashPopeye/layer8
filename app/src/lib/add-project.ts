import { setFocus } from "./focus";
import { pickFolder } from "./tauri";
import type { Client, Result } from "./types";

/** Asks for a git repository folder and adds it as a project, focusing it; null when the picker was cancelled. */
export async function addProject(client: Client): Promise<Result | null> {
  const path = await pickFolder();
  if (!path) return null;
  const [result] = await client.doOps([{ target: "app", action: "add-project", args: { path } }]);
  if (result.ok) setFocus(result.addr);
  return result;
}
