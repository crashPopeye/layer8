import { Archive, Ellipsis, Plug, SquareTerminal } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/spinner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, menuLabel } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { editable } from "@/lib/editable";
import { useClient, useNode } from "@/lib/react";
import { inSight } from "@/lib/sight";
import type { Addr, Node } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Composer } from "./composer";
import { awaited, bareCommand, empty, fold, isQueued, reduceAll, type SessionEvent, type Transcript } from "./model";
import { openSession, toggleTerminal } from "@/dock/Dock";
import { walk } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";
import { TerminalPane } from "./terminal-pane";
import { usePane } from "./terminal-store";
import { Background, ItemView, Work, type Answer } from "./transcript";

const page = 5000;
const window0 = 200;

/** The transcript before its first read settles, told apart from an empty one by identity. */
export const loadingTranscript: Transcript = { ...empty };

/** Reads a session's stored events, then follows its live ones, deltas included, catching up on what a dropped stream missed. */
export function useTranscript(addr: Addr | null): Transcript {
  const client = useClient();
  const [t, setT] = useState<{ addr: Addr | null; t: Transcript }>({ addr, t: loadingTranscript });
  useEffect(() => {
    if (!addr) return;
    const id8 = addr.slice("session:".length);
    let live = true;
    let loaded = false;
    let cur = empty;
    let buffered: SessionEvent[] = [];
    let queue: SessionEvent[] = [];
    let frame = 0;
    const show = () => live && setT({ addr, t: cur });
    const flush = () => {
      frame = 0;
      const next = reduceAll(queue, cur);
      queue = [];
      if (next === cur) return;
      cur = next;
      show();
    };
    const catchUp = async () => {
      flush();
      loaded = false;
      try {
        for (;;) {
          const { events } = await client.getJSON<{ events: SessionEvent[] }>(`/api/sessions/${id8}/events?after=${cur.lastId}&limit=${page}`);
          cur = reduceAll(events, cur);
          if (events.length < page) break;
        }
      } catch {}
      cur = reduceAll(buffered, cur);
      buffered = [];
      loaded = true;
      show();
    };
    let syncing = catchUp();
    const off = client.subscribe((e) => {
      if (e.type === "resync") syncing = syncing.then(catchUp);
      if (e.type !== "session" || e.data.session !== id8) return;
      if (!loaded) return void buffered.push(...e.data.events.filter((x) => !x.partial));
      queue.push(...e.data.events);
      frame ||= requestAnimationFrame(flush);
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      off();
    };
  }, [client, addr]);
  return t.addr === addr ? t.t : loadingTranscript;
}

/** The status dot colour of a session, by status. */
export const statusDot: Record<string, string> = {
  running: "bg-primary shadow-[0_0_0_3px] shadow-primary/20",
  starting: "bg-primary",
  waiting: "bg-wait",
  queued: "border border-wait",
  failed: "bg-bad",
  done: "bg-ok",
};

const mcpDot = (status: string) =>
  status === "connected" ? "bg-ok" : status === "failed" ? "bg-bad" : status === "pending" ? "bg-primary" : "bg-wait";

/** The MCP servers, connectors and plugins the session loaded, from its system/init event. */
function Capabilities({ caps }: { caps: any }) {
  const servers: { name: string; status: string }[] = caps?.mcpServers ?? [];
  const plugins: { name: string }[] = caps?.plugins ?? [];
  if (!servers.length && !plugins.length) return null;
  const worst = servers.find((s) => s.status === "failed") ?? servers.find((s) => s.status !== "connected");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="xs" className="font-mono text-[11px] text-muted-foreground" title="Loaded MCP servers and plugins">
          <span className={cn("size-1.5 rounded-full", mcpDot(worst?.status ?? "connected"))} />
          {servers.length} MCP · {plugins.length} plugins
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="p-2 text-[12px]">
        <p className={cn(menuLabel, "px-0 pt-0")}>MCP servers and connectors</p>
        {servers.map((s) => (
          <p key={s.name} className="flex items-center gap-2 py-0.5">
            <span className={cn("size-1.5 rounded-full", mcpDot(s.status))} />
            <span className="truncate">{s.name}</span>
            <span className="ml-auto font-mono text-[11px] text-muted-foreground">{s.status}</span>
          </p>
        ))}
        <p className={cn(menuLabel, "mt-1 px-0")}>Plugins</p>
        {plugins.map((p) => (
          <p key={p.name} className="flex items-center gap-2 py-0.5">
            <Plug className="size-3 text-muted-foreground" />
            {p.name}
          </p>
        ))}
      </PopoverContent>
    </Popover>
  );
}

const menuActions = ["interrupt", "fork", "open-terminal", "close"];

function Header({ node, task, onMessage }: { node: Node; task: Addr; onMessage: (m: string | null) => void }) {
  const client = useClient();
  const taskNode = useNode(task, 0).node;
  const terminal = usePane(task);
  const f = node.fields ?? {};
  const actions = node.actions.filter((a) => menuActions.includes(a.name));
  async function run(action: string) {
    const [r] = await client.doOps([{ target: node.addr, action }]);
    onMessage(r.ok ? null : (r.message ?? `${action} failed`));
    if (r.ok && action === "fork") openSession(r.addr, task);
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
      <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", statusDot[String(f.status)])} />
      <b className="truncate font-semibold">
        {node.title}
        {taskNode && <span className="font-normal text-muted-foreground"> · {taskNode.title}</span>}
      </b>
      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
        {[f.harness, f.model, f.status, Number(f.costUsd) > 0 && `$${Number(f.costUsd).toFixed(2)}`].filter(Boolean).join(" · ")}
      </span>
      <span className="flex-1" />
      <Button variant="ghost" size="icon-xs" title="Toggle terminal" aria-pressed={terminal !== null} onClick={() => toggleTerminal(task)}>
        <SquareTerminal />
      </Button>
      <Capabilities caps={f.capabilities} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" title="Session actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((a) => (
            <DropdownMenuItem key={a.name} title={a.help} onSelect={() => run(a.name)}>
              {a.name}
            </DropdownMenuItem>
          ))}
          {actions.length === 0 && <DropdownMenuItem disabled>No actions</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function SessionView({ node, task }: { node: Node; task: Addr }) {
  const client = useClient();
  const t = useTranscript(node.addr);
  const [message, setMessage] = useState<string | null>(null);
  const [shown, setShown] = useState(window0);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const pinnedTop = useRef<number | null>(null);
  const status = String(node.fields?.status ?? "");
  const approvals = (node.fields?.approvals ?? []) as { id: number; tool: string }[];
  const pending = useMemo(() => new Set(approvals.map((a) => a.id)), [approvals.map((a) => a.id).join()]);

  const answer: Answer = useCallback(
    async (id, action, always, input) => {
      const [r] = await client.doOps([{ target: node.addr, action, args: { approval: id, ...(always && { always }), ...(input !== undefined && { input }) } }]);
      setMessage(r.ok ? null : (r.message ?? `${action} failed`));
    },
    [client, node.addr],
  );

  const sendNow = useCallback(
    async (id: string) => {
      const [r] = await client.doOps([{ target: node.addr, action: "send-now", args: { message: id } }]);
      setMessage(r.ok ? null : (r.message ?? "send-now failed"));
    },
    [client, node.addr],
  );

  const openLauncher = useCallback(
    async (addr: string) => {
      const n = await client.getNode(addr as Addr, 0).catch(() => null);
      if (n?.fields?.task) openSession(n.addr, n.fields.task as Addr);
      else setMessage(`${addr} not found`);
    },
    [client],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey || e.altKey || editable(e.target) || (key !== "a" && key !== "d") || !approvals.length || approvals[0].tool === "AskUserQuestion") return;
      // Hidden tabs and kept views stay mounted: only a session in sight answers.
      if (!inSight(scroller.current)) return;
      e.preventDefault();
      if (key === "a") answer(approvals[0].id, "allow", e.shiftKey);
      else answer(approvals[0].id, "deny");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answer, approvals]);

  const pin = useCallback(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
    pinnedTop.current = el.scrollTop;
  }, []);

  useLayoutEffect(pin, [t, pin]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(pin);
    observer.observe(scroller.current!);
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, [pin]);

  return (
    <>
      <Header node={node} task={task} onMessage={setMessage} />
      <div
        ref={scroller}
        data-nav-scroll
        tabIndex={-1}
        className="transcript min-h-0 flex-1 overflow-auto px-3 py-2 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
        onScroll={(e) => {
          const el = e.currentTarget;
          // A pin's own scroll can come after the items grew (they are sized lazily), so it reads as a scroll up.
          if (el.scrollTop === pinnedTop.current) return;
          pinnedTop.current = null;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        <div ref={content}>
          {t.items.length > shown && (
            <Button variant="ghost" size="xs" className="mx-auto flex" onClick={() => setShown(shown + window0)}>
              Show {Math.min(window0, t.items.length - shown)} earlier
            </Button>
          )}
          {fold(t.items, pending, shown).map((it) =>
            it.kind === "work" ? (
              <Work key={it.key} item={it} answer={answer} pending={pending} />
            ) : (
            <ItemView
              key={it.key}
              item={it}
              queued={isQueued(it, status)}
              sendNow={sendNow}
              answer={answer}
              pending={pending}
              about={it.kind === "user" ? t.commands[bareCommand(it.text) ?? ""] : undefined}
              openLauncher={openLauncher}
            />
            ),
          )}
          <Background tasks={awaited(t, status)} />
          {t === loadingTranscript ? (
            <Loading className="px-0" />
          ) : (
            t.items.length === 0 && <p className="text-muted-foreground">No messages yet.</p>
          )}
          {node.fields?.error ? <p className="my-2 text-bad">{String(node.fields.error)}</p> : null}
        </div>
      </div>
      {message && <p className="border-t px-3 py-1 text-[12px] text-bad">{message}</p>}
    </>
  );
}

function SessionNode({ addr, task }: { addr: Addr; task: Addr }) {
  const { node, error } = useNode(addr, 0);
  if (error) return <p className="p-3 text-bad">{error.message}</p>;
  if (!node) return <Loading className="p-3" />;
  return <SessionView node={node} task={task} />;
}

/** Stands in for the composer on an archived task, whose worktree is gone: its sessions can be read, not resumed. */
function Archived({ task }: { task: Addr }) {
  const client = useClient();
  const [message, setMessage] = useState<string | null>(null);
  async function reopen() {
    const [r] = await client.doOps([{ target: task, action: "reopen" }]);
    setMessage(r.ok ? null : (r.message ?? "reopen failed"));
  }
  return (
    <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2 text-[12px] text-muted-foreground">
      <Archive className="size-3.5" />
      <span className="flex-1">{message ?? "This task is archived. Its sessions are read-only."}</span>
      <Button variant="outline" size="xs" onClick={reopen}>
        Reopen task
      </Button>
    </div>
  );
}

/** A session tab: the session's live transcript, approvals and composer, or a new-session composer for the task when session is null; read-only when the task is archived. */
export function SessionTab({ session, task }: { session: Addr | null; task: Addr }) {
  const { tree } = useTree();
  const item = walk(tree).find((i) => i.addr === task);
  const sessions = item?.sessions ?? [];
  const archived = item?.status === "archived";
  return (
    <div data-session-tab className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col">
        {session ? (
          <SessionNode addr={session} task={task} />
        ) : archived ? (
          <p className="flex-1 p-3 text-muted-foreground">This archived task has no sessions.</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-muted-foreground">
            <p>New session in {task}</p>
            <p className="text-[12px]">Choose the model and worktree below, then send the first prompt.</p>
          </div>
        )}
        {archived ? <Archived task={task} /> : <Composer task={task} session={session} sessions={sessions} />}
      </div>
      {!archived && <TerminalPane task={task} />}
    </div>
  );
}
