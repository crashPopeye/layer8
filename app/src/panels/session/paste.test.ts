import { describe, expect, it } from "vitest";
import { collapses, copyText, erase, expand, label, replace, segments, snap, spans, type Held } from "./paste";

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

describe("draft helpers", () => {
  const one: Held = { n: 1, label: "[Pasted text #1 +11 lines]", text: lines(11) };
  const two: Held = { n: 2, label: "[Pasted text #2 +1500 chars]", text: "x".repeat(1500) };
  const held = [one, two];
  const draft = `see ${one.label} and ${two.label}!`;
  const a = draft.indexOf(one.label);
  const aEnd = a + one.label.length;
  const b = draft.indexOf(two.label);
  const bEnd = b + two.label.length;

  it("finds each held label in text order", () => {
    expect(spans(draft, [two, one])).toEqual([
      { held: one, start: a, end: aEnd },
      { held: two, start: b, end: bEnd },
    ]);
    expect(spans("no labels here", held)).toEqual([]);
    expect(spans(`only ${two.label}`, held).map((s) => s.held.n)).toEqual([2]);
  });

  it("snaps a caret out of a label to the nearer edge", () => {
    expect(snap(draft, held, a + 2)).toBe(a);
    expect(snap(draft, held, aEnd - 2)).toBe(aEnd);
    expect(snap(draft, held, a)).toBe(a);
    expect(snap(draft, held, aEnd)).toBe(aEnd);
    expect(snap(draft, held, 1)).toBe(1);
  });

  it("erases whole labels", () => {
    expect(erase(draft, held, aEnd, aEnd, "Backspace")).toEqual({ text: `see  and ${two.label}!`, caret: a });
    expect(erase(draft, held, b, b, "Delete")).toEqual({ text: `see ${one.label} and !`, caret: b });
    expect(erase(draft, held, a + 3, aEnd + 2, "Backspace")).toEqual({ text: `see nd ${two.label}!`, caret: a });
    expect(erase(draft, held, 2, 2, "Backspace")).toBeNull();
    expect(erase(draft, held, a, a, "Backspace")).toBeNull();
    expect(erase(draft, held, aEnd, aEnd, "Delete")).toBeNull();
    expect(erase(draft, held, 0, 3, "Delete")).toBeNull();
  });

  it("replaces a selection widened to whole labels", () => {
    expect(replace(draft, held, a + 5, a + 5 + 3, "X")).toEqual({ text: `see X and ${two.label}!`, caret: a + 1 });
    expect(replace(draft, held, 0, 3, "look")).toEqual({ text: `look ${one.label} and ${two.label}!`, caret: 4 });
    expect(replace("", [], 0, 0, one.label)).toEqual({ text: one.label, caret: one.label.length });
  });

  it("copies a selection with each label as its pasted text", () => {
    expect(copyText(draft, held, 0, aEnd)).toBe(`see ${one.text}`);
    expect(copyText(draft, held, a + 2, aEnd + 4)).toBe(`${one.text} and`);
    expect(copyText(draft, held, 0, 3)).toBe("see");
  });

  it("expands labels and says where the pasted texts are", () => {
    expect(expand("plain text", held)).toEqual({ text: "plain text", pastes: [] });

    const r = expand(draft, held);
    expect(r.text).toBe(`see ${one.text} and ${two.text}!`);
    expect(r.pastes.map((p) => r.text.slice(p.start, p.end))).toEqual([one.text, two.text]);

    const edges = expand(`${one.label} mid ${two.label}`, held);
    expect(edges.text).toBe(`${one.text} mid ${two.text}`);
    expect(edges.pastes).toEqual([
      { start: 0, end: one.text.length },
      { start: one.text.length + 5, end: edges.text.length },
    ]);

    expect(expand(`${one.label} ${two.label}`, [two])).toEqual({ text: `${one.label} ${two.text}`, pastes: [{ start: one.label.length + 1, end: one.label.length + 1 + two.text.length }] });
    expect(expand("[Pasted text #1 +11 line", held)).toEqual({ text: "[Pasted text #1 +11 line", pastes: [] });
  });
});
