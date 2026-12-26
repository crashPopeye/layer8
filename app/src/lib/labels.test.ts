import { describe, expect, it } from "vitest";
import { labels, step, type Key } from "./labels";

describe("labels", () => {
  it.each([0, 1, 25, 26, 60, 625, 626])("gives %i unique labels, none a prefix of another, without y", (n) => {
    const all = labels(n);
    expect(all).toHaveLength(n);
    expect(new Set(all).size).toBe(n);
    // In sorted order a prefix comes right before one of the labels it starts.
    const sorted = [...all].sort();
    expect(sorted.filter((l, i) => sorted[i + 1]?.startsWith(l))).toEqual([]);
    expect(all.join("")).not.toContain("y");
  });

  it("keeps labels as short as the count permits, easy letters first", () => {
    const lengths = (n: number) => labels(n).reduce<Record<number, number>>((c, l) => ({ ...c, [l.length]: (c[l.length] ?? 0) + 1 }), {});
    expect(labels(4)).toEqual(["a", "s", "d", "f"]);
    expect(lengths(25)).toEqual({ 1: 25 });
    expect(lengths(26)).toEqual({ 1: 24, 2: 2 });
    expect(lengths(60)).toEqual({ 1: 23, 2: 37 });
    expect(labels(60).slice(22, 25)).toEqual(["b", "na", "ns"]);
    expect(lengths(625)).toEqual({ 2: 625 });
    expect(lengths(626)).toEqual({ 2: 624, 3: 2 });
  });
});

describe("step", () => {
  const key = (key: string, init: Partial<Key> = {}): Key => ({ key, metaKey: false, ctrlKey: false, altKey: false, repeat: false, ...init });
  const shown = ["a", "s", "na", "ns", null];

  it("picks a whole label and narrows to the ones that start with the letters", () => {
    expect(step(key("s"), "press", "", shown)).toEqual({ do: "pick", index: 1 });
    expect(step(key("n"), "press", "", shown)).toEqual({ do: "type", typed: "n" });
    expect(step(key("s"), "press", "n", shown)).toEqual({ do: "pick", index: 3 });
  });

  it("takes capitals, as Caps Lock gives", () => {
    expect(step(key("N"), "press", "", shown)).toEqual({ do: "type", typed: "n" });
    expect(step(key("A"), "press", "n", shown)).toEqual({ do: "pick", index: 2 });
  });

  it("takes a letter back with Backspace", () => {
    expect(step(key("Backspace"), "press", "n", shown)).toEqual({ do: "type", typed: "" });
    expect(step(key("Backspace"), "press", "", shown)).toEqual({ do: "none" });
  });

  it("ignores letters that match no label in sight", () => {
    expect(step(key("q"), "press", "", shown)).toEqual({ do: "none" });
    expect(step(key("d"), "press", "n", shown)).toEqual({ do: "none" });
    expect(step(key("d"), "press", "", ["a", "s", null])).toEqual({ do: "none" });
    expect(step(key("n"), "press", "", ["a", null, null])).toEqual({ do: "none" });
  });

  it("closes on Esc and ⌃[", () => {
    expect(step(key("Escape"), "press", "n", shown)).toEqual({ do: "close" });
    expect(step(key("[", { ctrlKey: true }), "press", "", shown)).toEqual({ do: "close" });
  });

  it("ignores a held key, a key with a modifier and keys that are no letter", () => {
    expect(step(key("a", { repeat: true }), "press", "", shown)).toEqual({ do: "none" });
    for (const mod of ["metaKey", "ctrlKey", "altKey"] as const) expect(step(key("a", { [mod]: true }), "press", "", shown)).toEqual({ do: "none" });
    for (const k of ["Shift", "Enter", "Tab", "ArrowDown", " "]) expect(step(key(k), "press", "", shown)).toEqual({ do: "none" });
  });

  it("changes to copy labels with y, which does nothing there", () => {
    expect(step(key("y"), "press", "", shown)).toEqual({ do: "copy" });
    expect(step(key("Y"), "press", "n", shown)).toEqual({ do: "copy" });
    expect(step(key("y"), "copy", "", shown)).toEqual({ do: "none" });
    expect(step(key("y", { repeat: true }), "press", "", shown)).toEqual({ do: "none" });
    expect(step(key("s"), "copy", "", shown)).toEqual({ do: "pick", index: 1 });
  });
});
