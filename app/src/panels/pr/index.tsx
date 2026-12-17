import { GitPullRequest, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import { show } from "@/dock/Dock";
import { taskOf, useFocus } from "@/lib/focus";
import { useAction, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { prIcon } from "./badge";
import { checkTone, prOf, prStatus, prsOf, prView, rollup, toneText, type Label, type PRRef, type Tone } from "./model";

/** The focused task's pull request and its sub-tasks' pull requests: state, checks with failing logs, review threads, and the fix buttons. */
export function PRPanel() {
  const task = taskOf(useFocus());
  if (!task) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
        <GitPullRequest className="size-5" />
        <p>Focus a task to see its pull request.</p>
      </div>
    );
  }
  return <PullRequest key={task} addr={task} />;
}

const dot: Record<Tone, string> = { ok: "bg-ok", bad: "bg-bad", wait: "bg-wait", primary: "bg-primary", muted: "bg-muted-foreground" };

function Pill({ label }: { label: Label }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-[11px]", toneText[label.tone])}>{label.text}</span>;
}

function PullRequest({ addr }: { addr: Addr }) {
  const { node, error } = useNode(addr, 0);
  const action = useAction(addr);
  const can = (name: string) => node?.actions.some((a) => a.name === name) ?? false;
  const pr = prOf(node);
  const feedback = !action.busy && action.result && (
    <p className={cn("select-text", action.result.ok ? "text-muted-foreground" : "text-bad")}>{action.result.message}</p>
  );

  if (error) return <p className="p-3 text-bad">{error.message}</p>;
  if (!node) return <Loading className="p-3" />;
  const subs = prsOf(node);
  if (!pr) {
    return (
      <div className="flex h-full flex-col gap-4 overflow-auto p-3">
        <div className="flex flex-col items-start gap-2 text-muted-foreground">
          <p>No pull request yet.</p>
          <div className="flex gap-2">
            {can("open-pr") && (
              <Button size="sm" disabled={!!action.busy} onClick={() => action.run("open-pr")}>
                {action.busy === "open-pr" && <Spinner className="text-current" />}
                Open PR
              </Button>
            )}
            {can("refresh-pr") && (
              <Button size="sm" variant="ghost" disabled={!!action.busy} onClick={() => action.run("refresh-pr")}>
                {action.busy === "refresh-pr" && <Spinner className="text-current" />}
                Find PR
              </Button>
            )}
          </div>
          {feedback}
        </div>
        {subs.length > 0 && <SubPRs prs={subs} root={addr} />}
      </div>
    );
  }

  const v = prView(pr);
  return (
    <div className="flex h-full flex-col gap-4 overflow-auto p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="font-semibold hover:underline" onClick={() => openUrl(pr.url)}>
          #{pr.number}
        </button>
        <span className="font-mono text-[11px] text-muted-foreground">→ {pr.base}</span>
        <Pill label={v.state} />
        {v.review && <Pill label={v.review} />}
        {v.merge && <Pill label={v.merge} />}
        <Button variant="ghost" size="icon-xs" className="ml-auto" title="Refresh" disabled={!can("refresh-pr") || !!action.busy} onClick={() => action.run("refresh-pr")}>
          {action.busy === "refresh-pr" ? <Spinner className="text-current" /> : <RefreshCw />}
        </Button>
      </div>

      <section className="flex flex-col gap-1">
        <h3 className="flex text-[11px] text-muted-foreground">
          Checks<span className="ml-auto">{v.summary}</span>
        </h3>
        {v.checks.map((c) => (
          <div key={c.name + c.url}>
            <button className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-muted" onClick={() => c.url && openUrl(c.url)}>
              <span className={cn("size-2 shrink-0 rounded-full", dot[checkTone[c.state]])} />
              <span className="truncate">{c.name}</span>
              <span className={cn("ml-auto text-[11px]", toneText[checkTone[c.state]])}>{c.state}</span>
            </button>
            {c.logTail && (
              <pre className="mt-1 max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-[11px] leading-4 whitespace-pre-wrap select-text">
                {c.logTail}
              </pre>
            )}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="text-[11px] text-muted-foreground">Unresolved threads ({pr.unresolvedThreads})</h3>
        {pr.threads.map((t) => (
          <button key={t.url} className="flex flex-col gap-0.5 rounded-md border p-2 text-left hover:bg-muted" onClick={() => openUrl(t.url)}>
            <span className="font-mono text-[11px] text-muted-foreground">
              {t.path}:{t.line} · {t.author}
              {t.replies > 0 && ` · ${t.replies} ${t.replies === 1 ? "reply" : "replies"}`}
              {t.outdated && " · outdated"}
            </span>
            <span className="line-clamp-3">{t.body}</span>
          </button>
        ))}
      </section>

      {can("start-session") && (
        <div className="flex gap-2">
          <Button size="sm" disabled={!v.canFixCI || !!action.busy} onClick={() => action.run("start-session", { skill: "fix-ci" })}>
            Fix CI
          </Button>
          <Button size="sm" variant="outline" disabled={!v.canAddress || !!action.busy} onClick={() => action.run("start-session", { skill: "address-comments" })}>
            Address comments
          </Button>
        </div>
      )}
      {feedback}
      {subs.length > 0 && <SubPRs prs={subs} root={addr} />}
    </div>
  );
}

const segments = (addr: Addr) => addr.split("/").length;

/** The sub-tasks' pull requests, indented by depth below root; a row focuses its sub-task, its number opens the PR. */
function SubPRs({ prs, root }: { prs: PRRef[]; root: Addr }) {
  const sum = rollup(prs.map((r) => r.pr));
  return (
    <section className="flex flex-col gap-1">
      <h3 className="flex text-[11px] text-muted-foreground">
        Sub-task PRs<span className={cn("ml-auto", toneText[sum.label.tone])}>{`${sum.merged}/${sum.total} merged`}</span>
      </h3>
      {prs.map((r) => {
        const { Icon, className } = prIcon(r.pr);
        const status = prStatus(r.pr);
        return (
          <div
            key={r.addr}
            role="button"
            tabIndex={0}
            data-nav-item
            className="flex cursor-default items-center gap-2 rounded-md px-1 py-0.5 hover:bg-muted"
            style={{ paddingLeft: `${0.25 + (segments(r.addr) - segments(root) - 1) * 0.75}rem` }}
            onClick={() => show(r.addr)}
            onKeyDown={(e) => e.key === "Enter" && show(r.addr)}
          >
            <Icon className={cn("size-3.5 shrink-0", className)} />
            <button
              className="shrink-0 font-mono text-[11px] hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                openUrl(r.pr.url);
              }}
            >
              #{r.pr.number}
            </button>
            <span className="truncate">{r.title}</span>
            <span className={cn("ml-auto shrink-0 text-[11px]", toneText[status.tone])}>{status.text}</span>
          </div>
        );
      })}
    </section>
  );
}
