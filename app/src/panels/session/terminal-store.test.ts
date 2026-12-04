import { expect, it, vi } from "vitest";
import { hideTerminal, paneHeight, paneOf, setPaneHeight, showTerminal } from "./terminal-store";

it("shows and hides each task's terminal independently", () => {
  showTerminal("task:a", "terminal:1");
  showTerminal("task:b", "terminal:2");
  hideTerminal("task:a");
  expect(paneOf("task:a")).toBeNull();
  expect(paneOf("task:b")).toBe("terminal:2");
});

it("clamps the pane height and remembers it across reloads", async () => {
  vi.stubGlobal("innerHeight", 1000);
  setPaneHeight(50);
  expect(paneHeight()).toBe(120);
  setPaneHeight(5000);
  expect(paneHeight()).toBe(800);
  setPaneHeight(333);
  expect(localStorage.getItem("layer8:terminal-height")).toBe("333");

  vi.resetModules();
  const fresh = await import("./terminal-store");
  expect(fresh.paneHeight()).toBe(333);
  vi.unstubAllGlobals();
});
