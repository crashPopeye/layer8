import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const tauri = vi.hoisted(() => ({
  isTauri: vi.fn(() => true),
  check: vi.fn(),
  relaunch: vi.fn(async () => {}),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: tauri.isTauri, invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: tauri.check }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: tauri.relaunch }));
vi.mock("./connect", () => ({ daemonInfo: async () => ({ url: "http://127.0.0.1:7979", token: "s3cret" }) }));

let updater: typeof import("./updater");
const state = () => renderHook(() => updater.useUpdate()).result.current;
const release = (version: string) => ({
  version,
  currentVersion: "1.0.0",
  body: "## What's Changed\n* Faster diffs",
  downloadAndInstall: vi.fn(async () => {}),
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  updater = await import("./updater");
});

it("finds an update in the background without opening the dialog, and installs it from the dialog", async () => {
  const update = release("1.1.0");
  tauri.check.mockResolvedValue(update);
  await updater.checkForUpdate();
  expect(tauri.check).toHaveBeenCalledWith({ headers: { Authorization: "Bearer s3cret" } });
  expect(state().update).toBe(update);
  expect(state().open).toBeFalsy();

  act(() => updater.showUpdate());
  expect(state().open).toBe(true);
  act(() => updater.dismissUpdate());
  expect(state()).toEqual({ update });

  await updater.installUpdate();
  expect(update.downloadAndInstall).toHaveBeenCalled();
  expect(tauri.relaunch).toHaveBeenCalled();
});

it("polls every hour so a release published while the app runs shows up", async () => {
  vi.useFakeTimers();
  tauri.check.mockResolvedValue(null);
  updater.watchForUpdates();
  await vi.waitFor(() => expect(tauri.check).toHaveBeenCalledTimes(1));
  expect(state().update).toBeUndefined();

  const update = release("1.1.0");
  tauri.check.mockResolvedValue(update);
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  expect(tauri.check).toHaveBeenCalledTimes(2);
  expect(state().update).toBe(update);
  vi.useRealTimers();
});

it("opens the dialog on a manual check, and reports up to date or failures", async () => {
  const update = release("1.1.0");
  tauri.check.mockResolvedValue(update);
  await updater.checkForUpdate(true);
  expect(state()).toEqual({ update, open: true });

  act(() => updater.dismissUpdate());
  tauri.check.mockRejectedValue(new Error("offline"));
  await updater.checkForUpdate();
  expect(state()).toEqual({ update });
  await updater.checkForUpdate(true);
  expect(state().message).toMatch(/failed: Error: offline/);
  expect(state().update).toBe(update);
});

it("stays quiet without an update unless asked", async () => {
  tauri.check.mockResolvedValue(null);
  await updater.checkForUpdate();
  expect(state()).toEqual({});
  await updater.checkForUpdate(true);
  expect(state().message).toBe("layer8 is up to date.");
});

it("reports checking during a manual check and clears it on the result", async () => {
  let resolve!: (u: null) => void;
  tauri.check.mockReturnValue(new Promise((r) => (resolve = r)));
  const done = updater.checkForUpdate(true);
  expect(state().checking).toBe(true);
  resolve(null);
  await done;
  expect(state()).toEqual({ message: "layer8 is up to date." });
});
