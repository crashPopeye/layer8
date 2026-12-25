import { describe, expect, it } from "vitest";
import { gWait, idle, vimKey, type VimState } from "./vim";

const key = (k: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

/** Types keys one after the other at the given times, and gives the command of each. */
function typeKeys(keys: [string, number][]) {
  let state: VimState = idle;
  return keys.map(([k, at]) => {
    const r = vimKey(key(k), state, at);
    state = r.state;
    return r.command;
  });
}

describe("vimKey", () => {
  it("gives a command for each single key", () => {
    expect(vimKey(key("j"), idle, 0).command).toBe("down");
    expect(vimKey(key("k"), idle, 0).command).toBe("up");
    expect(vimKey(key("h"), idle, 0).command).toBe("left");
    expect(vimKey(key("l"), idle, 0).command).toBe("right");
    expect(vimKey(key("G"), idle, 0).command).toBe("bottom");
    expect(vimKey(key("H"), idle, 0).command).toBe("previous-tab");
    expect(vimKey(key("L"), idle, 0).command).toBe("next-tab");
    expect(vimKey(key("Enter"), idle, 0).command).toBe("open");
  });

  it("gives top for g then g", () => {
    expect(typeKeys([["g", 0], ["g", 100]])).toEqual([undefined, "top"]);
  });

  it("forgets a first g after gWait", () => {
    expect(typeKeys([["g", 0], ["g", gWait + 1], ["g", gWait + 50]])).toEqual([undefined, undefined, "top"]);
  });

  it("runs another key after a g and clears the g", () => {
    expect(typeKeys([["g", 0], ["j", 10], ["g", 20]])).toEqual([undefined, "down", undefined]);
  });

  it("ignores keys with ⌘, ⌃ or ⌥, and clears a waiting g", () => {
    expect(vimKey(key("j", { metaKey: true }), idle, 0).command).toBeUndefined();
    expect(vimKey(key("j", { ctrlKey: true }), idle, 0).command).toBeUndefined();
    expect(vimKey(key("j", { altKey: true }), idle, 0).command).toBeUndefined();
    const g = vimKey(key("g"), idle, 0).state;
    const r = vimKey(key("g", { metaKey: true }), g, 10);
    expect(r).toEqual({ state: idle });
  });

  it("gives half a page for ⌃d and ⌃u, and clears a waiting g", () => {
    const g = vimKey(key("g"), idle, 0).state;
    expect(vimKey(key("d", { ctrlKey: true }), g, 10)).toEqual({ command: "half-down", state: idle });
    expect(vimKey(key("u", { ctrlKey: true }), g, 10)).toEqual({ command: "half-up", state: idle });
  });

  it("ignores d and u alone, or with another modifier next to ⌃", () => {
    expect(vimKey(key("d"), idle, 0).command).toBeUndefined();
    expect(vimKey(key("u"), idle, 0).command).toBeUndefined();
    expect(vimKey(key("d", { ctrlKey: true, metaKey: true }), idle, 0).command).toBeUndefined();
    expect(vimKey(key("d", { ctrlKey: true, altKey: true }), idle, 0).command).toBeUndefined();
    expect(vimKey(key("D", { ctrlKey: true, shiftKey: true }), idle, 0).command).toBeUndefined();
    // With caps lock on, ⇧ gives a lower case letter.
    expect(vimKey(key("d", { ctrlKey: true, shiftKey: true }), idle, 0).command).toBeUndefined();
  });

  it("ignores other keys, such as J", () => {
    expect(vimKey(key("J"), idle, 0).command).toBeUndefined();
    expect(vimKey(key("x"), idle, 0).command).toBeUndefined();
  });
});
