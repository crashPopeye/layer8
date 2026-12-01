import { describe, expect, it } from "vitest";
import { defaultLayout, flip, hide, layoutOf, move, show } from "./layout";

const l = { left: ["hints", "branch"], right: ["usage", "gone", "clock"] };
const known = new Set(["hints", "branch", "usage", "clock"]);

describe("layoutOf", () => {
  it("defaults when nothing is saved, fills a missing side, keeps a full layout", () => {
    expect(layoutOf(null)).toEqual(defaultLayout);
    expect(layoutOf(undefined)).toEqual(defaultLayout);
    expect(layoutOf({ right: ["clock"] })).toEqual({ left: [], right: ["clock"] });
    expect(layoutOf(l)).toEqual(l);
  });
});

it("shows a hidden segment at the end of the right side, once", () => {
  expect(show(l, "pr")).toEqual({ left: ["hints", "branch"], right: ["usage", "gone", "clock", "pr"] });
  expect(show(l, "hints")).toBe(l);
});

it("hides a segment from either side", () => {
  expect(hide(l, "hints")).toEqual({ left: ["branch"], right: l.right });
  expect(hide(l, "clock")).toEqual({ left: l.left, right: ["usage", "gone"] });
});

it("moves a segment within its side, skipping unknown ids and stopping at the edges", () => {
  expect(move(l, "branch", -1, known)).toEqual({ left: ["branch", "hints"], right: l.right });
  expect(move(l, "hints", -1, known)).toBe(l);
  expect(move(l, "branch", 1, known)).toBe(l);
  expect(move(l, "clock", -1, known)).toEqual({ left: l.left, right: ["clock", "gone", "usage"] });
});

it("flips a segment to the end of the other side", () => {
  expect(flip(l, "hints")).toEqual({ left: ["branch"], right: ["usage", "gone", "clock", "hints"] });
  expect(flip(l, "usage")).toEqual({ left: ["hints", "branch", "usage"], right: ["gone", "clock"] });
});
