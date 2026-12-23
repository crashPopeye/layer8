import { Archive, ChevronDown, ChevronRight, FolderGit2, MessageSquare, Plus, Zap } from "lucide-react";
import { useRef, useState } from "react";
import { ErrorBoundary } from "@/components/error-card";
import { ShortcutIcons } from "@/components/shortcuts";
import { Button } from "@/components/ui/button";
import { Loading, Spinner } from "@/components/ui/spinner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { newDraft, openPanel, show } from "@/dock/Dock";
import { taskOf, useFocus } from "@/lib/focus";
import { useClient, useNode } from "@/lib/react";
import { takesAway, usePending } from "@/lib/pending";
import { runAction } from "@/lib/run-action";
import type { Action, Addr, Summary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useUnread } from "@/lib/unread";
import { useLabelling } from "@/shell/Labels";
import { toast } from "@/shell/Toasts";
import { type Badge, useBadges } from "./badges";
import { dots, TaskCard, TitleInput } from "./card";
import { SidebarMenu } from "./menu";
import { StageChip, StageSubmenu, useStages } from "./stage";
import { DropLine, justDragged, useReorder } from "./reorder";
import { attention, collapsedSet, counts, liveStatus, quickProject, rows, taskMenu, walk, type TreeItem } from "./tree";
import { useTree } from "./use-tree";

/** The right-click menu of a task: complete as soon as it opens; rename edits in place, set-stage opens a Status submenu. */
function TaskMenu({ task, onRename }: { task: TreeItem; onRename: () => void }) {
  const client = useClient();
  const stages = useStages() ?? [];
  const select = (a: Action) => (a.name === "rename" ? onRename() : runAction(client, task.addr, a));
  return <MenuItems addr={task.addr} actions={taskMenu(task.status)} onSelect={select} stage={task.stage} stages={stages} />;
}

/** The right-click menu of a project or session: the actions it offers right now. */
function NodeMenu({ addr }: { addr: Addr }) {
  const client = useClient();
  const actions = (useNode(addr, 0).node?.actions ?? []).filter((a) => a.name !== "move");
  return <MenuItems addr={addr} actions={actions} onSelect={(a) => runAction(client, addr, a)} />;
}

interface MenuItemsProps {
  addr: Addr;
  actions: Action[];
  onSelect: (a: Action) => void;
  stage?: string;
  stages?: string[];
}

function MenuItems({ addr, actions, onSelect, stage, stages = [] }: MenuItemsProps) {
  return (
    <>
      <ContextMenuItem onSelect={() => show(addr)}>Open</ContextMenuItem>
      <ContextMenuSeparator />
      {actions.map((a) =>
        a.name === "set-stage" ? (
          <StageSubmenu key={a.name} addr={addr} stage={stage} choices={stages} />
        ) : (
          <ContextMenuItem key={a.name} title={a.help} onSelect={() => onSelect(a)}>
            {a.name}
          </ContextMenuItem>
        ),
      )}
    </>
  );
}

const hiddenLabel = { waiting: "A task inside waits for approval", unread: "A task inside has a reply you have not read" };

const indent = (depth: number) => ({ paddingLeft: 4 + depth * 14 });
const dot = (status?: string) => <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", dots[status ?? ""])} />;

/** What a task row shows on its right: its state when not plain active, then its live/total sessions and, collapsed, its sub-tasks. */
function TaskBadge({ item, status, open }: { item: TreeItem; status?: string; open: boolean }) {
  const c = counts(item);
  const parts = [
    status === "waiting" ? <span className="text-wait">approve</span> : !["active", "running", "unread"].includes(status ?? "") && status,
    c.sessions > 0 && (
      <span className="flex items-center gap-0.5" title={`${c.sessions} session${c.sessions > 1 ? "s" : ""}${c.live > 0 ? `, ${c.live} live` : ""}`}>
        <MessageSquare className="size-3" />
        {c.live > 0 ? `▶${c.live} · ${c.sessions}` : c.sessions}
      </span>
    ),
    !open && c.subtasks > 0 && `↳${c.subtasks}`,
  ].filter(Boolean);
  return (
    <span className="flex gap-1.5">
      {parts.map((p, i) => (
        <span key={i}>{p}</span>
      ))}
    </span>
  );
}

/** The badges registered for rows of kind on, each isolated so one that throws shows ⚠ instead of breaking the tree. */
function Badges({ addr, on }: { addr: Addr; on: Badge["on"] }) {
  return useBadges(on).map((b) => (
    <ErrorBoundary key={b.id} title={b.title} fallback={(e) => <span title={`${b.title}: ${e.message}`}>⚠</span>}>
      <b.component addr={addr} />
    </ErrorBoundary>
  ));
}

interface TreeRowProps {
  item: TreeItem;
  depth: number;
  siblings: Addr[];
  open: boolean;
  onToggle: () => void;
}

function TreeRow({ item, depth, siblings, open, onToggle }: TreeRowProps) {
  const focus = useFocus();
  const project = item.kind === "project";
  const unread = useUnread();
  const status = liveStatus(item, unread);
  const hidden = project && !open ? attention(item, unread) : undefined;
  const Chevron = open ? ChevronDown : ChevronRight;
  const selected = focus === item.addr;
  const expandable = item.children.length > 0 || item.sessions.length > 0;
  const [hover, setHover] = useState(false);
  const labelling = useLabelling();
  const [renaming, setRenaming] = useState(false);
  const renameOnClose = useRef(false);
  const client = useClient();
  const pending = usePending(item.addr);
  const leaving = takesAway(pending);
  const stages = useStages();
  const reorder = useReorder(item.addr, item.title, renaming || leaving ? [] : siblings);
  const rename = (title: string) =>
    client.doOps([{ target: item.addr, action: "rename", args: { title } }]).then(([r]) => !r.ok && toast("error", r.message ?? "rename failed"));
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={leaving}>
        <div
          role="treeitem"
          data-nav-item
          tabIndex={-1}
          aria-selected={selected}
          aria-disabled={leaving}
          {...reorder.props}
          onClick={() => !justDragged() && show(item.addr)}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          style={indent(depth)}
          className={cn(
            "group relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-1.5 hover:bg-muted outline-none focus-visible:ring-1 focus-visible:ring-ring",
            project && "mt-2 text-[11px] text-muted-foreground",
            selected && "bg-muted text-foreground",
            leaving && "pointer-events-none opacity-60",
            reorder.dragging && "opacity-50",
          )}
        >
          {reorder.ghost}
          <button
            aria-label={open ? "Collapse" : "Expand"}
            className={cn("grid size-4 place-items-center text-muted-foreground", !expandable && "invisible")}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <Chevron className="size-3" />
          </button>
          {reorder.side && <DropLine side={reorder.side} />}
          {pending ? <Spinner /> : project ? <FolderGit2 className="size-3.5" /> : dot(status)}
          {renaming ? (
            <TitleInput title={item.title} onRename={rename} onClose={() => setRenaming(false)} className="font-normal" />
          ) : (
            <span className={cn("truncate", status === "unread" && "font-medium", hidden && "text-foreground")}>{item.title}</span>
          )}
          <StageChip stage={item.stage} known={!stages || stages.includes(item.stage ?? "")} />
          <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">
            {project ? (
              <span className="flex items-center gap-1">
                {hidden && (
                  <span role="img" aria-label={hiddenLabel[hidden]} title={hiddenLabel[hidden]} className="flex">
                    {dot(hidden)}
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title="New task"
                  className="opacity-0 group-hover:opacity-100 labelling:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    newDraft(item.addr);
                  }}
                >
                  <Plus />
                </Button>
              </span>
            ) : (
              <span className="flex items-center gap-2.5">
                {(hover || labelling) && <ShortcutIcons addr={item.addr} go={() => show(item.addr)} />}
                <Badges addr={item.addr} on="task" />
                <TaskBadge item={item} status={status} open={open} />
              </span>
            )}
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (!renameOnClose.current) return;
          renameOnClose.current = false;
          e.preventDefault();
          setRenaming(true);
        }}
      >
        {project ? <NodeMenu addr={item.addr} /> : <TaskMenu task={item} onRename={() => (renameOnClose.current = true)} />}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function SessionRow({ session, task, depth }: { session: Summary; task: Addr; depth: number }) {
  const selected = useFocus() === session.addr;
  const [hover, setHover] = useState(false);
  const labelling = useLabelling();
  const leaving = takesAway(usePending(task));
  const pending = usePending(session.addr);
  const unread = useUnread().has(session.addr);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={leaving}>
        <div
          role="treeitem"
          data-nav-item
          tabIndex={-1}
          aria-selected={selected}
          aria-disabled={leaving}
          onClick={() => show(session.addr, task)}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          style={indent(depth)}
          className={cn(
            "flex cursor-default items-center gap-1.5 rounded-md py-1 pr-1.5 hover:bg-muted outline-none focus-visible:ring-1 focus-visible:ring-ring",
            selected && "bg-muted text-foreground",
            leaving && "pointer-events-none opacity-60",
          )}
        >
          <span className="size-4 shrink-0" />
          <span className="grid size-4 place-items-center">{leaving || pending ? <Spinner /> : dot(unread ? "unread" : session.status)}</span>
          <span className={cn("truncate", unread ? "font-medium text-foreground" : "text-muted-foreground")}>{session.title}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            {(hover || labelling) && <ShortcutIcons addr={session.addr} go={() => show(session.addr, task)} />}
            <Badges addr={session.addr} on="session" />
            {session.status === "waiting" ? <span className="text-wait">approve</span> : session.status}
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <NodeMenu addr={session.addr} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

const collapsedKey = "layer8:collapsed";

function readToggled(): Record<Addr, boolean> {
  try {
    return JSON.parse(localStorage.getItem(collapsedKey) ?? "{}");
  } catch {
    return {};
  }
}

/** The sidebar: the menu on top, the scrolling tree of projects, tasks, sub-tasks and sessions, and the focused task's card pinned below. */
export function TasksPanel() {
  const { tree, error, loaded } = useTree();
  const [toggled, setToggled] = useState(readToggled);

  const collapsed = collapsedSet(tree, toggled);
  const toggle = (addr: Addr) => {
    const next = { ...toggled, [addr]: !collapsed.has(addr) };
    localStorage.setItem(collapsedKey, JSON.stringify(next));
    setToggled(next);
  };

  return (
    <div className="flex h-full flex-col">
      <SidebarMenu />
      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2" role="tree" data-nav-pane>
        <div className="flex items-center gap-1 px-1.5 text-[11px] text-muted-foreground">
          <span className="flex-1">Tasks</span>
          <Button variant="ghost" size="icon-xs" title="Archived tasks" onClick={() => openPanel("archived")}>
            <Archive />
          </Button>
          <Button variant="ghost" size="icon-xs" title="Quick task, outside any project" onClick={() => newDraft(quickProject)}>
            <Zap />
          </Button>
        </div>
        {error && (
          <p className="px-2 text-bad" role="status">
            {error.message}. Trying again…
          </p>
        )}
        {rows(tree, collapsed).map((r) =>
          r.kind === "session" ? (
            <SessionRow key={r.session.addr} session={r.session} task={r.task} depth={r.depth} />
          ) : (
            <TreeRow key={r.item.addr} item={r.item} depth={r.depth} siblings={r.siblings} open={!collapsed.has(r.item.addr)} onToggle={() => toggle(r.item.addr)} />
          ),
        )}
        {!loaded && <Loading />}
        {loaded && tree.length === 0 && !error && (
          <p className="px-2 text-muted-foreground">
            No projects yet. Add a git repository from Projects, or{" "}
            <button type="button" className="underline hover:text-foreground" onClick={() => openPanel("welcome")}>
              open Welcome
            </button>
            .
          </p>
        )}
      </div>
      <FocusedTask tree={tree} />
    </div>
  );
}

/** The card of the focused task. */
function FocusedTask({ tree }: { tree: TreeItem[] }) {
  const task = taskOf(useFocus());
  const item = task ? walk(tree).find((i) => i.addr === task) : undefined;
  if (!item) return null;
  return (
    <div className="max-h-[50%] shrink-0 overflow-auto border-t p-2">
      <TaskCard key={item.addr} item={item} />
    </div>
  );
}
