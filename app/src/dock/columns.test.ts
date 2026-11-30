import { expect, it } from "vitest";
import { areaOf, rightColumn, type GridNode } from "./columns";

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
