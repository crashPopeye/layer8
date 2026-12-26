import { expect, it } from "vitest";
import { combo, hasModifier, match, resolve } from "./keymap";

const press = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

it("writes a pressed key with its modifiers", () => {
  expect(combo(press("n", { metaKey: true }))).toBe("⌘N");
  expect(combo(press("N", { metaKey: true, shiftKey: true }))).toBe("⌘⇧N");
  expect(combo(press(" ", { ctrlKey: true, altKey: true }))).toBe("⌃⌥Space");
  expect(combo(press("Shift", { shiftKey: true }))).toBeNull();
  expect(hasModifier("⌘,")).toBe(true);
  expect(hasModifier("⇧N")).toBe(false);
});

it("matches events against built-in keys and overrides", () => {
  const keys = resolve({ "new-task": "⌘⇧M", palette: "" });
  expect(keys.palette).toBe("⌘K");
  expect(keys["tab-3"]).toBe("⌘3");
  expect(match(keys, press("m", { metaKey: true, shiftKey: true }))).toBe("new-task");
  expect(match(keys, press("n", { metaKey: true }))).toBeUndefined();
  expect(match(keys, press("N", { metaKey: true, shiftKey: true }))).toBe("new-subtask");
  expect(match(keys, press("k"))).toBeUndefined();
});

it("gives ⌘; to an older command bound to it rather than to the labels", () => {
  expect(match(resolve(), press(";", { metaKey: true }))).toBe("labels");
  expect(match(resolve({ "tab-9": "⌘;" }), press(";", { metaKey: true }))).toBe("tab-9");
});

it("falls back to built-in keys when the daemon sends no bindings", () => {
  expect(resolve(null).palette).toBe("⌘K");
  expect(resolve(undefined).palette).toBe("⌘K");
});
