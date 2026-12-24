import { expect, it } from "vitest";
import { allPRs, defaultPR, prStatus, prsOf, rollup, type PR, type PRRef } from "./model";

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

it("rolls sub-task PRs up to a merged count and the most urgent status", () => {
  const merged = pr({ state: "merged" });
  expect(rollup([merged, merged, merged])).toEqual({ merged: 3, total: 3, label: { text: "merged", tone: "primary" } });
  expect(rollup([merged, pr({ checksState: "failure" }), pr({ draft: true })])).toEqual({ merged: 1, total: 3, label: { text: "failing", tone: "bad" } });
  expect(rollup([pr({ draft: true }), pr({ checksState: "pending" })]).label).toEqual({ text: "checks", tone: "wait" });
});

it("reads no sub-task PRs from a node without the field", () => {
  expect(prsOf({ addr: "task:a", kind: "task", title: "a", fields: {}, children: [], actions: [] })).toEqual([]);
});

const ref = (number: number, p: Partial<PR> = {}, addr: PRRef["addr"] = "task:a"): PRRef => ({ addr, title: `T${number}`, pr: pr({ number, url: `u/${number}`, ...p }) });

it("lists the task's own PR, then linked ones, then the sub-tasks'", () => {
  const node = { addr: "task:a" as const, kind: "task", title: "A", children: [], actions: [] };
  const own = pr({ url: "u/42" });
  expect(allPRs({ ...node, fields: { pr: own, prs: [ref(2, {}, "task:a/b")], linkedPrs: [ref(3)] } }).map((r) => [r.addr, r.title, r.pr.number])).toEqual([
    ["task:a", "A", 42],
    ["task:a", "T3", 3],
    ["task:a/b", "T2", 2],
  ]);
  expect(allPRs({ ...node, fields: { pr: { ...own, title: "Own" } } }).map((r) => r.title)).toEqual(["Own"]);
  expect(allPRs({ ...node, fields: {} })).toEqual([]);
});

it("shows the task's own open PR first, else the open one that most needs attention", () => {
  const own = ref(1);
  const failing = ref(2, { checksState: "failure" });
  const approved = ref(3, { reviewDecision: "approved" });
  const closed = ref(4, { state: "closed" });
  expect(defaultPR([own, failing], own.pr)).toBe(own);
  const merged = ref(1, { state: "merged" });
  expect(defaultPR([merged, approved, failing], merged.pr)).toBe(failing);
  expect(defaultPR([closed, approved], null)).toBe(approved);
  expect(defaultPR([merged, closed], merged.pr)).toBe(merged);
  expect(defaultPR([], null)).toBeUndefined();
});
