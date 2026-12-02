import { expect, it } from "vitest";
import { greeting } from "./greetings";

it("maps the random range onto the first and last lines", () => {
  expect(greeting(() => 0)).toBe("What are we cooking today?");
  expect(greeting(() => 0.999)).toBe("One task at a time.");
});
