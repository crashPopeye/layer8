import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { openPanel, show } from "@/dock/Dock";
import { useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { linkedOf, type PR, prOf, prStatus, prsOf, rollup, toneText } from "./model";

/** The icon and colour of a PR's state, GitHub style. */
export function prIcon(pr: PR) {
  if (pr.state === "merged") return { Icon: GitMerge, className: "text-purple-500" };
  if (pr.state === "closed") return { Icon: GitPullRequestClosed, className: "text-bad" };
  if (pr.draft) return { Icon: GitPullRequestDraft, className: "text-muted-foreground" };
  return { Icon: GitPullRequest, className: "text-ok" };
}

/** A task's pull request as a state icon, plus a merged/total counter of its linked and sub-task PRs; click opens the PR panel for the task. */
export function PRBadge({ addr }: { addr: Addr }) {
  const node = useNode(addr, 0).node;
  const pr = prOf(node);
  const others = [...linkedOf(node), ...prsOf(node)];
  if (!pr && !others.length) return null;
  const { Icon, className } = pr ? prIcon(pr) : { Icon: GitPullRequest, className: "text-muted-foreground" };
  const sum = rollup(others.map((s) => s.pr));
  const title = [
    pr && `PR #${pr.number}: ${prStatus(pr).text}`,
    others.length > 0 && `Other PRs: ${sum.merged}/${sum.total} merged${sum.label.text === "merged" ? "" : `, ${sum.label.text}`}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      title={title}
      aria-label={title}
      className="flex items-center gap-0.5 hover:opacity-80"
      onClick={(e) => {
        e.stopPropagation();
        show(addr);
        openPanel("pr");
      }}
    >
      <Icon className={cn("size-3.5", className)} />
      {others.length > 0 && <span className={cn("text-[10px] tabular-nums", toneText[sum.label.tone])}>{`${sum.merged}/${sum.total}`}</span>}
    </button>
  );
}
