import { expect, it } from "vitest";
import { areaOf, dropArea, placeIn, rightColumn, type GridNode } from "./columns";

const g = (id: string): GridNode => ({ type: "leaf", data: { id } });
const b = (...data: GridNode[]): GridNode => ({ type: "branch", data });
const R = new Set(["R"]);

it("keeps groups created inside the right column in it", () => {
  expect(rightColumn(b(g("C"), g("R")), true, R)).toEqual(["R"]);
  expect(rightColumn(b(g("C"), b(g("R"), g("R2"))), true, R)).toEqual(["R", "R2"]);
  expect(rightColumn(b(g("C"), b(g("R"), b(g("R2"), g("R3")))), true, R)).toEqual(["R", "R2", "R3"]);
});

it("puts groups left of the right column in the center", () => {
  expect(rightColumn(b(g("C"), g("N"), g("R")), true, R)).toEqual(["R"]);
  expect(rightColumn(b(g("C"), g("C2"), g("R")), true, R)).toEqual(["R"]);
});

it("finds the right column under a full-width bottom row", () => {
  expect(rightColumn(b(b(g("C"), g("R")), g("B")), false, R)).toEqual(["R"]);
});

it("has no right column when no group is known to be in it", () => {
  expect(rightColumn(b(g("C"), g("C2")), true, new Set())).toEqual([]);
  expect(rightColumn(g("C"), true, new Set())).toEqual([]);
});

it("opens right and right-bottom slots on the right, others in the center", () => {
  expect([areaOf("right"), areaOf("right-bottom"), areaOf("left"), areaOf(undefined)]).toEqual(["right", "right", "center", "center"]);
});

it("places a panel in the wanted area when allowed, else in its first allowed one", () => {
  expect([placeIn(undefined, "right"), placeIn(["center"], "right"), placeIn(["center"], "center")]).toEqual(["right", "center", "center"]);
});

it("knows the area of a drop on a tab bar or above, below or onto a pane", () => {
  expect([dropArea("right", "tab", "center"), dropArea("right", "header_space", "left"), dropArea("center", "header_space", "center")]).toEqual(["right", "right", "center"]);
  expect([dropArea("right", "content", "center"), dropArea("right", "content", "top"), dropArea("right", "content", "bottom")]).toEqual(["right", "right", "right"]);
});

it("leaves drops beside a pane or on the outer edge to the grid", () => {
  expect([dropArea("right", "content", "left"), dropArea("center", "content", "right"), dropArea("center", "edge", "bottom")]).toEqual([null, null, null]);
});
