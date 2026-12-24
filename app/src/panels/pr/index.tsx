import { GitPullRequest, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import { show } from "@/dock/Dock";
import { taskOf, useFocus } from "@/lib/focus";
import { useAction, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr, Node } from "@/lib/types";
import { cn } from "@/lib/utils";
import { prIcon } from "./badge";
import { allPRs, checkTone, defaultPR, prOf, prStatus, prView, rollup, toneText, type Label, type PRRef, type Tone } from "./model";

/** The focused task's pull requests, linked and sub-tasks' ones included: state, checks with failing logs, review threads, and the fix buttons. */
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

/** The task's pull requests: one alone in full, several as a list with the picked one below it. */
function PullRequest({ addr }: { addr: Addr }) {
  const { node, error } = useNode(addr, 0);
  const [picked, setPicked] = useState<string | null>(null);
  if (error) return <p className="p-3 text-bad">{error.message}</p>;
  if (!node) return <Loading className="p-3" />;

  const own = prOf(node);
  const refs = allPRs(node);
  const shown = refs.find((r) => r.pr.url === picked) ?? defaultPR(refs, own);
  if (!shown) return <NoPR node={node} text="No pull request yet." />;
  if (own && refs.length === 1) return <Detail key={own.url} item={shown} />;
  return (
    <div className="flex h-full flex-col">
      {!own && <NoPR node={node} text="No pull request from this task's branch." />}
      <PRList prs={refs} root={addr} shown={shown.pr.url} onPick={setPicked} />
      <div className="min-h-0 flex-1 border-t">
        <Detail key={shown.pr.url} item={shown} root={addr} />
      </div>
    </div>
  );
}

function Feedback({ action }: { action: ReturnType<typeof useAction> }) {
  if (action.busy || !action.result) return null;
  return <p className={cn("select-text", action.result.ok ? "text-muted-foreground" : "text-bad")}>{action.result.message}</p>;
}

const offers = (node: Node | null, name: string) => node?.actions.some((a) => a.name === name) ?? false;

/** What a task without its own pull request offers: opening it, or looking for it on GitHub. */
function NoPR({ node, text }: { node: Node; text: string }) {
  const action = useAction(node.addr);
  return (
    <div className="flex flex-col items-start gap-2 p-3 text-muted-foreground">
      <p>{text}</p>
      <div className="flex gap-2">
        {offers(node, "open-pr") && (
          <Button size="sm" disabled={!!action.busy} onClick={() => action.run("open-pr")}>
            {action.busy === "open-pr" && <Spinner className="text-current" />}
            Open PR
          </Button>
        )}
        {offers(node, "refresh-pr") && (
          <Button size="sm" variant="ghost" disabled={!!action.busy} onClick={() => action.run("refresh-pr")}>
            {action.busy === "refresh-pr" && <Spinner className="text-current" />}
            Find PR
          </Button>
        )}
      </div>
      <Feedback action={action} />
    </div>
  );
}

/** One pull request in full, acting on the task it belongs to; root is the task whose list it was picked from. */
function Detail({ item: { addr, pr }, root }: { item: PRRef; root?: Addr }) {
  const { node } = useNode(addr, 0);
  const action = useAction(addr);
  const can = (name: string) => offers(node, name);
  const start = (skill: string, title: string) => action.run("start-session", { skill, prompt: pr.url, title: `${title} #${pr.number}` });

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
      {root && (pr.title || pr.head) && (
        <p className="select-text">
          {pr.title} <span className="font-mono text-[11px] text-muted-foreground">{pr.head}</span>
        </p>
      )}
      {root && addr !== root && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => show(addr)}>
          Open sub-task
        </Button>
      )}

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
          <Button size="sm" disabled={!v.canFixCI || !!action.busy} onClick={() => start("fix-ci", "Fix CI")}>
            Fix CI
          </Button>
          <Button size="sm" variant="outline" disabled={!v.canAddress || !!action.busy} onClick={() => start("address-comments", "Address comments")}>
            Address comments
          </Button>
        </div>
      )}
      <Feedback action={action} />
    </div>
  );
}

const segments = (addr: Addr) => addr.split("/").length;

/** The pull requests, indented by depth below root; a row shows its PR in the panel, its number opens it on GitHub. */
function PRList({ prs, root, shown, onPick }: { prs: PRRef[]; root: Addr; shown: string; onPick: (url: string) => void }) {
  const sum = rollup(prs.map((r) => r.pr));
  return (
    <section className="flex max-h-[45%] shrink-0 flex-col gap-1 overflow-auto p-3">
      <h3 className="flex text-[11px] text-muted-foreground">
        Pull requests<span className={cn("ml-auto", toneText[sum.label.tone])}>{`${sum.merged}/${sum.total} merged`}</span>
      </h3>
      {prs.map(({ addr, title, pr }) => {
        const { Icon, className } = prIcon(pr);
        const status = prStatus(pr);
        const checks = pr.state === "open" && pr.checksState;
        return (
          <div
            key={pr.url}
            role="button"
            tabIndex={0}
            data-nav-item
            aria-current={pr.url === shown}
            className="flex cursor-default items-center gap-2 rounded-md px-1 py-0.5 hover:bg-muted aria-[current=true]:bg-muted"
            style={{ paddingLeft: `${0.25 + Math.max(0, segments(addr) - segments(root) - 1) * 0.75}rem` }}
            onClick={() => onPick(pr.url)}
            onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onPick(pr.url)}
          >
            <Icon className={cn("size-3.5 shrink-0", className)} />
            <button
              className="shrink-0 font-mono text-[11px] hover:underline"
              onClick={(e) => {
                e.stopPropagation();
                openUrl(pr.url);
              }}
            >
              #{pr.number}
            </button>
            <span className="truncate">{title}</span>
            <span className="ml-auto flex shrink-0 items-center gap-2 text-[11px]">
              {pr.unresolvedThreads > 0 && (
                <span className="text-muted-foreground">{`${pr.unresolvedThreads} ${pr.unresolvedThreads === 1 ? "thread" : "threads"}`}</span>
              )}
              {checks && (
                <span role="img" aria-label={`Checks: ${checks}`} title={`Checks: ${checks}`} className={cn("size-2 rounded-full", dot[checkTone[checks]])} />
              )}
              <span className={toneText[status.tone]}>{status.text}</span>
            </span>
          </div>
        );
      })}
    </section>
  );
}
