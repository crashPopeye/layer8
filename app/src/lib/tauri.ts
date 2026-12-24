import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Image } from "@/panels/session/model";

/** Asks the user for a folder: the native picker in the app, a prompt in the browser. */
export async function pickFolder(): Promise<string | null> {
  if (isTauri()) return invoke<string | null>("pick_folder");
  return window.prompt("Path of the project folder");
}

/** The bytes of a dropped image that the agent may not read by its path, or null when the path is enough. */
export function readDropped(path: string): Promise<(Image & { name: string }) | null> {
  return invoke("read_dropped", { path });
}

/** Opens an https link in the default browser. */
export function openUrl(url: string) {
  if (isTauri()) invoke("open_url", { url });
  else window.open(url, "_blank", "noopener");
}
