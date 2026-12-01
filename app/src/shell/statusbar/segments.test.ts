import { expect, it } from "vitest";
import { gitText, prText } from "./segments";

it("writes git counts, null when there is nothing to show", () => {
  expect(gitText({ ahead: 2, changed: 3 })).toBe("↑2 ●3");
  expect(gitText({ ahead: 0, behind: 1 })).toBe("↓1");
  expect(gitText({ ahead: 0, behind: 0, changed: 0 })).toBeNull();
  expect(gitText(null)).toBeNull();
});

it("writes a pull request's state, checks and threads", () => {
  const pr = { number: 48, state: "open" as const, draft: false, checksState: "" as const, unresolvedThreads: 0 };
  expect(prText({ ...pr, draft: true })).toBe("#48 draft");
  expect(prText({ ...pr, checksState: "pending", unresolvedThreads: 2 })).toBe("#48 open · checks pending · 2 threads");
  expect(prText({ ...pr, state: "merged", checksState: "success", unresolvedThreads: 1 })).toBe("#48 merged");
});
