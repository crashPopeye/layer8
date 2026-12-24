import type { Addr, Node } from "@/lib/types";

/** A task's `pr` field, as `internal/github` stores it. */
export interface PR {
  number: number;
  /** Absent, like head, on a PR stored by an older daemon. */
  title?: string;
  head?: string;
  url: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  base: string;
  mergeable: "mergeable" | "conflicting" | "unknown";
  reviewDecision: "" | "approved" | "changes_requested" | "review_required";
  checksState: "" | "success" | "failure" | "pending";
  checks: Check[];
  unresolvedThreads: number;
  threads: Thread[];
}

export interface Check {
  name: string;
  state: "pending" | "success" | "failure" | "skipped";
  url: string;
  logTail?: string;
}

export interface Thread {
  path: string;
  line: number;
  author: string;
  body: string;
  url: string;
  outdated: boolean;
  replies: number;
}

/** A colour from the theme tokens. */
export type Tone = "ok" | "bad" | "wait" | "primary" | "muted";

export interface Label {
  text: string;
  tone: Tone;
}

/** Returns the task's pull request, or null when it has none. */
export function prOf(node: Node | null): PR | null {
  return (node?.fields?.pr as PR | null | undefined) ?? null;
}

/** A pull request in a task's lists, with the task it belongs to. */
export interface PRRef {
  addr: Addr;
  title: string;
  pr: PR;
}

/** Returns the pull requests of the task's sub-tasks, or [] when there are none. */
export function prsOf(node: Node | null): PRRef[] {
  return (node?.fields?.prs as PRRef[] | null | undefined) ?? [];
}

/** Returns the other pull requests linked to the task or its sub-tasks, or [] when there are none. */
export function linkedOf(node: Node | null): PRRef[] {
  return (node?.fields?.linkedPrs as PRRef[] | null | undefined) ?? [];
}

/** Every pull request of the task: its own, then its linked ones, then its sub-tasks'. */
export function allPRs(node: Node | null): PRRef[] {
  const pr = prOf(node);
  const own = node && pr ? [{ addr: node.addr, title: pr.title || node.title, pr }] : [];
  return [...own, ...linkedOf(node), ...prsOf(node)];
}

/** The PR to show first: the task's own while it is open, else the open one that most needs attention. */
export function defaultPR(refs: PRRef[], own: PR | null): PRRef | undefined {
  const open = refs.filter((r) => r.pr.state === "open");
  return (
    open.find((r) => r.pr.url === own?.url) ??
    open.sort((a, b) => urgency[prStatus(a.pr).tone] - urgency[prStatus(b.pr).tone])[0] ??
    refs[0]
  );
}

const urgency: Record<Tone, number> = { bad: 0, wait: 1, muted: 2, ok: 3, primary: 4 };

/** Sums up a set of PRs: how many merged, and the status of the one that most needs attention. */
export function rollup(prs: PR[]) {
  const labels = prs.filter((p) => p.state !== "merged").map(prStatus);
  const label: Label = labels.sort((a, b) => urgency[a.tone] - urgency[b.tone])[0] ?? { text: "merged", tone: "primary" };
  return { merged: prs.length - labels.length, total: prs.length, label };
}

const order: Record<Check["state"], number> = { failure: 0, pending: 1, success: 2, skipped: 3 };

/** What the PR panel shows: labelled state, review and mergeability, and checks with failures first. */
export function prView(pr: PR) {
  const state: Label =
    pr.state === "merged"
      ? { text: "Merged", tone: "primary" }
      : pr.state === "closed"
        ? { text: "Closed", tone: "muted" }
        : pr.draft
          ? { text: "Draft", tone: "muted" }
          : { text: "Open", tone: "ok" };
  const review: Label | null = {
    approved: { text: "Approved", tone: "ok" } as Label,
    changes_requested: { text: "Changes requested", tone: "bad" } as Label,
    review_required: { text: "Review required", tone: "wait" } as Label,
    "": null,
  }[pr.reviewDecision];
  const merge: Label | null =
    pr.state !== "open"
      ? null
      : {
          mergeable: { text: "No conflicts", tone: "ok" } as Label,
          conflicting: { text: "Conflicts", tone: "bad" } as Label,
          unknown: { text: "Mergeability unknown", tone: "muted" } as Label,
        }[pr.mergeable];
  const checks = [...pr.checks].sort((a, b) => order[a.state] - order[b.state]);
  const count = (s: Check["state"]) => pr.checks.filter((c) => c.state === s).length;
  const summary = pr.checks.length
    ? (["failure", "pending", "success"] as const)
        .filter((s) => count(s))
        .map((s) => `${count(s)} ${{ failure: "failing", pending: "running", success: "passed" }[s]}`)
        .join(" · ")
    : "No checks";
  return { state, review, merge, checks, summary, canFixCI: pr.checksState === "failure", canAddress: pr.unresolvedThreads > 0 || pr.reviewDecision === "changes_requested" };
}

/** The text colour class of a tone. */
export const toneText: Record<Tone, string> = {
  ok: "text-ok",
  bad: "text-bad",
  wait: "text-wait",
  primary: "text-primary",
  muted: "text-muted-foreground",
};

/** The tone of a check state. */
export const checkTone: Record<Check["state"], Tone> = { failure: "bad", pending: "wait", success: "ok", skipped: "muted" };

/** The one word a task row shows for its PR: whatever most needs attention, coloured by tone. */
export function prStatus(pr: PR): Label {
  if (pr.state === "merged") return { text: "merged", tone: "primary" };
  if (pr.state === "closed") return { text: "closed", tone: "muted" };
  if (pr.mergeable === "conflicting") return { text: "conflicts", tone: "bad" };
  if (pr.checksState === "failure") return { text: "failing", tone: "bad" };
  if (pr.reviewDecision === "changes_requested") return { text: "changes", tone: "bad" };
  if (pr.draft) return { text: "draft", tone: "muted" };
  if (pr.checksState === "pending") return { text: "checks", tone: "wait" };
  if (pr.reviewDecision === "approved") return { text: "approved", tone: "ok" };
  return { text: "review", tone: "wait" };
}
