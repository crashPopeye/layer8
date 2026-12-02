import { openPanel, show } from "@/dock/Dock";
import { useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { prOf, prStatus, toneText } from "./model";

/** A task's pull request number and status; click opens the PR panel for the task. */
export function PRBadge({ addr }: { addr: Addr }) {
  const pr = prOf(useNode(addr, 0).node);
  if (!pr) return null;
  const status = prStatus(pr);
  return (
    <button
      title={`PR #${pr.number}: ${status.text}`}
      className={cn("hover:underline", toneText[status.tone])}
      onClick={(e) => {
        e.stopPropagation();
        show(addr);
        openPanel("pr");
      }}
    >
      #{pr.number} {status.text}
    </button>
  );
}
