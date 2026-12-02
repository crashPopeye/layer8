import { expect, it } from "vitest";
import { prStatus, type PR } from "./model";

const pr = (p: Partial<PR>): PR => ({
  number: 42,
  url: "",
  state: "open",
  draft: false,
  base: "main",
  mergeable: "mergeable",
  reviewDecision: "review_required",
  checksState: "success",
  checks: [],
  unresolvedThreads: 0,
  threads: [],
  ...p,
});

it("names what a PR most needs, most urgent first", () => {
  expect(prStatus(pr({ state: "merged", checksState: "failure" }))).toEqual({
    text: "merged",
    tone: "primary",
  });
  expect(prStatus(pr({ mergeable: "conflicting", checksState: "failure" }))).toEqual({ text: "conflicts", tone: "bad" });
  expect(prStatus(pr({ checksState: "failure", reviewDecision: "approved" }))).toEqual({ text: "failing", tone: "bad" });
  expect(prStatus(pr({ draft: true, checksState: "pending" }))).toEqual({
    text: "draft",
    tone: "muted",
  });
  expect(prStatus(pr({ checksState: "pending" }))).toEqual({
    text: "checks",
    tone: "wait",
  });
  expect(prStatus(pr({ reviewDecision: "approved" }))).toEqual({
    text: "approved",
    tone: "ok",
  });
  expect(prStatus(pr({}))).toEqual({ text: "review", tone: "wait" });
});
