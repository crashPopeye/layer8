import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { daemonInfo } from "./connect";

/** An available update, whether its dialog is open, and the outcome of a check the user asked for. */
export interface UpdateState {
  update?: Update;
  open?: boolean;
  installing?: boolean;
  checking?: boolean;
  message?: string;
}

const checkEvery = 60 * 60 * 1000;

let state: UpdateState = {};
const subscribers = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  subscribers.forEach((s) => s());
}

/** Returns the current update state, re-rendering when it changes. */
export function useUpdate(): UpdateState {
  return useSyncExternalStore(
    (s) => {
      subscribers.add(s);
      return () => subscribers.delete(s);
    },
    () => state,
  );
}

/** Asks the daemon's update feed for a newer layer8; a manual check opens the dialog and also reports "up to date" and failures. */
export async function checkForUpdate(manual = false) {
  if (!isTauri()) {
    if (manual) set({ message: "Updates install in the layer8 app, not in a browser." });
    return;
  }
  if (state.installing) return;
  if (manual) set({ update: state.update, checking: true });
  try {
    const info = await daemonInfo();
    const update = await check({ headers: info ? { Authorization: `Bearer ${info.token}` } : {} });
    if (update) set({ update, open: manual || state.open });
    else if (manual) set({ message: "layer8 is up to date." });
  } catch (e) {
    if (manual) set({ update: state.update, message: `Checking for updates failed: ${e}` });
  }
}

/** Checks for an update now and then every hour, so a new release shows up without a restart. */
export function watchForUpdates() {
  checkForUpdate();
  setInterval(checkForUpdate, checkEvery);
}

/** Opens the dialog with the available update's changelog. */
export function showUpdate() {
  set({ update: state.update, open: true });
}

/** Downloads and installs the available update, then restarts the app. */
export async function installUpdate() {
  const { update } = state;
  if (!update) return;
  set({ update, open: true, installing: true });
  try {
    await update.downloadAndInstall();
    await relaunch();
  } catch (e) {
    set({ update, message: `Installing the update failed: ${e}` });
  }
}

/** Closes the dialog; an available update stays one click away in the title bar. */
export function dismissUpdate() {
  set({ update: state.update });
}
