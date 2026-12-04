import { expect, it } from "vitest";
import { turnEnded } from "./sound";

it("rings only when a working session starts waiting on the user", () => {
  const m = (status: string) => new Map([["session:a", status]]);
  expect(turnEnded(m("running"), m("idle"))).toBe(true);
  expect(turnEnded(m("running"), m("waiting"))).toBe(true);
  expect(turnEnded(m("idle"), m("idle"))).toBe(false);
  expect(turnEnded(m("queued"), m("running"))).toBe(false);
  expect(turnEnded(new Map(), m("idle"))).toBe(false);
});
