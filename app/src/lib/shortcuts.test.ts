import { describe, expect, it } from "vitest";
import { fill, matches, shortcutsFor, type Rule } from "./shortcuts";

const linear = { link: { url: "https://linear.app/acme/issue/ENG-482", label: "ENG-482" }, pr: null };
const github = { link: { url: "https://github.com/acme/api/issues/7", label: "#7" }, pr: { number: 12, url: "https://github.com/acme/api/pull/12" } };

describe("matches", () => {
  it.each([
    [undefined, linear, true],
    ["link", linear, true],
    ["link", {}, false],
    ["pr", linear, false],
    ["pr", github, true],
    ["link.url~linear.app", linear, true],
    ["link.url~linear.app", github, false],
    ["link.url~linear.app", {}, false],
    ["shortcuts", { shortcuts: [] }, false],
  ] as const)("%s on %j is %s", (when, fields, want) => {
    expect(matches(when, fields)).toBe(want);
  });
});

describe("fill", () => {
  it.each([
    ["{link.url}", linear, "https://linear.app/acme/issue/ENG-482"],
    ["PR #{pr.number}", github, "PR #12"],
    ["PR #{pr.number}", linear, "PR #"],
    ["{link}", linear, ""],
    ["plain", {}, "plain"],
  ] as const)("%s on %j is %s", (template, fields, want) => {
    expect(fill(template, fields)).toBe(want);
  });
});

describe("shortcutsFor", () => {
  const rules: Rule[] = [
    { label: "Linear", on: "task", when: "link.url~linear.app", url: "{link.url}" },
    { label: "PR #{pr.number}", on: "task", when: "pr", panel: "pr" },
    { label: "Logs", on: "session", url: "https://grafana.example/{id}" },
  ];

  it("shows the Linear rule only for a Linear link and hides the PR rule without a PR", () => {
    expect(shortcutsFor({ kind: "task", fields: linear }, rules)).toEqual([{ label: "Linear", url: "https://linear.app/acme/issue/ENG-482", panel: undefined }]);
    expect(shortcutsFor({ kind: "task", fields: github }, rules)).toEqual([{ label: "PR #12", url: undefined, panel: "pr" }]);
  });

  it("keeps rules to their kind and puts pinned shortcuts after them", () => {
    const session = { kind: "session", fields: { id: "abc", shortcuts: [{ label: "Spec", url: "https://notion.so/spec" }] } };
    expect(shortcutsFor(session, rules).map((s) => s.label)).toEqual(["Logs", "Spec"]);
    expect(shortcutsFor(session, rules)[0].url).toBe("https://grafana.example/abc");
  });
});
