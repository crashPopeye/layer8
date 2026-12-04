import { expect, it } from "vitest";
import { endedTurns } from "./sound";

it("rings only when a working session starts waiting on the user", () => {
  const m = (status: string) => new Map([["session:a", status]]);
  expect(endedTurns(m("running"), m("idle"))).toEqual(["session:a"]);
  expect(endedTurns(m("running"), m("waiting"))).toEqual(["session:a"]);
  expect(endedTurns(m("idle"), m("idle"))).toEqual([]);
  expect(endedTurns(m("queued"), m("running"))).toEqual([]);
  expect(endedTurns(new Map(), m("idle"))).toEqual([]);
});
