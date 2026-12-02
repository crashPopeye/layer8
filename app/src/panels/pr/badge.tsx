import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import { openPanel, show } from "@/dock/Dock";
import { useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { type PR, prOf, prStatus } from "./model";

/** The icon and colour of a PR's state, GitHub style. */
function prIcon(pr: PR) {
  if (pr.state === "merged") return { Icon: GitMerge, className: "text-purple-500" };
  if (pr.state === "closed") return { Icon: GitPullRequestClosed, className: "text-bad" };
  if (pr.draft) return { Icon: GitPullRequestDraft, className: "text-muted-foreground" };
  return { Icon: GitPullRequest, className: "text-ok" };
}

/** A task's pull request as a state icon; click opens the PR panel for the task. */
export function PRBadge({ addr }: { addr: Addr }) {
  const pr = prOf(useNode(addr, 0).node);
  if (!pr) return null;
  const { Icon, className } = prIcon(pr);
  return (
    <button
      title={`PR #${pr.number}: ${prStatus(pr).text}`}
      aria-label={`PR #${pr.number}: ${prStatus(pr).text}`}
      className={cn("flex items-center hover:opacity-80", className)}
      onClick={(e) => {
        e.stopPropagation();
        show(addr);
        openPanel("pr");
      }}
    >
      <Icon className="size-3.5" />
    </button>
  );
}
