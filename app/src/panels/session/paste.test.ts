import { describe, expect, it } from "vitest";
import { collapses, label, segments } from "./paste";

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");

describe("collapses", () => {
  it("collapses more than 10 lines", () => {
    expect(collapses(lines(10))).toBe(false);
    expect(collapses(lines(11))).toBe(true);
  });

  it("collapses more than 1,000 characters", () => {
    expect(collapses("x".repeat(1000))).toBe(false);
    expect(collapses("x".repeat(1001))).toBe(true);
  });
});

describe("label", () => {
  it("counts lines, or characters for one line", () => {
    expect(label(1, lines(30))).toBe("[Pasted text #1 +30 lines]");
    expect(label(2, "x".repeat(1500))).toBe("[Pasted text #2 +1500 chars]");
  });
});

describe("segments", () => {
  const text = "look at this:\nPASTE\nthanks";
  const at = (s: string) => ({ start: text.indexOf(s), end: text.indexOf(s) + s.length });

  it("keeps a message without pastes as one plain part", () => {
    expect(segments(text)).toEqual([{ text }]);
    expect(segments(text, [])).toEqual([{ text }]);
    expect(segments("", [])).toEqual([]);
  });

  it("cuts out a paste at the start, in the middle and at the end", () => {
    expect(segments(text, [at("look")])).toEqual([{ text: "look", n: 1 }, { text: " at this:\nPASTE\nthanks" }]);
    expect(segments(text, [at("PASTE")])).toEqual([{ text: "look at this:\n" }, { text: "PASTE", n: 1 }, { text: "\nthanks" }]);
    expect(segments(text, [at("thanks")])).toEqual([{ text: "look at this:\nPASTE\n" }, { text: "thanks", n: 1 }]);
  });

  it("numbers two pastes in order", () => {
    expect(segments(text, [at("PASTE"), at("thanks")])).toEqual([
      { text: "look at this:\n" },
      { text: "PASTE", n: 1 },
      { text: "\n" },
      { text: "thanks", n: 2 },
    ]);
  });

  it("leaves bad ranges as plain text", () => {
    const overlap = [at("PASTE"), { start: at("PASTE").start + 2, end: text.length }];
    expect(segments(text, overlap)).toEqual([{ text: "look at this:\n" }, { text: "PASTE", n: 1 }, { text: "\nthanks" }]);
    expect(segments(text, [{ start: 5, end: text.length + 1 }])).toEqual([{ text }]);
    expect(segments(text, [{ start: 9, end: 4 }])).toEqual([{ text }]);
    expect(segments(text, [{ start: -1, end: 4 }])).toEqual([{ text }]);
    expect(segments(text, [at("thanks"), at("PASTE")])).toEqual([{ text: "look at this:\nPASTE\n" }, { text: "thanks", n: 1 }]);
  });
});
