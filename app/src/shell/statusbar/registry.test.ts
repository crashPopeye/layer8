import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { registerSegment, useSegments } from "./registry";

const current = () => renderHook(() => useSegments()).result.current;

it("registers segments by id, a second registration replacing the first", () => {
  const component = () => null;
  registerSegment({ id: "a", title: "A", component });
  registerSegment({ id: "a", title: "A2", component });
  expect(current().get("a")?.title).toBe("A2");
});

it("unregisters a segment only while it is still the registered one", () => {
  const component = () => null;
  const off = registerSegment({ id: "x", title: "X", component });
  registerSegment({ id: "x", title: "X2", component });
  off();
  expect(current().get("x")?.title).toBe("X2");
});
