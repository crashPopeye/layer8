import {
  DockviewReact,
  themeAbyssSpaced,
  type DockviewApi,
  type DockviewGroupPanel,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { FileText, GitCompare, MessageSquare, MessageSquarePlus, Plus, Puzzle, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore, type FunctionComponent, type HTMLAttributes } from "react";
import { ErrorBoundary } from "@/components/error-card";
import { TerminalView } from "@/components/terminal";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useKeys } from "@/lib/keymap";
import { getFocus, setFocus, taskOf, useFocus } from "@/lib/focus";
import { useClient, useNode } from "@/lib/react";
import type { Addr, Client, Summary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ArtifactTab } from "@/panels/artifacts";
import { Changes } from "@/panels/changes";
import { SessionTab, statusDot } from "@/panels/session";
import { latest, walk } from "@/panels/tasks/tree";
import { currentTree } from "@/panels/tasks/use-tree";
import { getChrome, onChrome, setChrome } from "@/shell/chrome";
import { toast } from "@/shell/Toasts";
import {
  arrangement,
  artifactTab,
  diffTab,
  focusOf,
  isCurrent,
  kindOf,
  newTab,
  sessionTab,
  terminalTab,
  type Content,
  type Kind,
  type Layout,
  type Params,
} from "./content";
import { panel, placement, usePanels, type Slot } from "./registry";
import { closedStack, dropAt, othersOf, rightOf, stripOf, type StripGroup, type TabState } from "./tabs";

let dock: DockviewApi | null = null;
let client: Client | null = null;
let pendingSave: (() => Promise<unknown>) | null = null;
const closed = closedStack();
let panes: StripGroup[] = [];
let strip: ReturnType<typeof stripOf> = [];
const stripSubscribers = new Set<() => void>();

const inspectorTabs = ["artifacts", "changes", "pr", "files"];

function groupsBySlot(api: DockviewApi): Partial<Record<Slot, DockviewGroupPanel>> {
  const groups: Partial<Record<Slot, DockviewGroupPanel>> = {};
  for (const p of api.panels) {
    const slot = p.params?.slot as Slot | undefined;
    if (slot && !groups[slot] && p.group.api.location.type === "grid") groups[slot] = p.group;
  }
  return groups;
}

/** Shows a panel: a registered tool panel as a center tab, or the side area that replaced a built-in one. */
export function openPanel(id: string, slot?: Slot) {
  if (id === "tasks") return setChrome({ sidebar: true });
  if (inspectorTabs.includes(id)) return setChrome({ inspector: true, inspectorTab: id });
  if (id === "session") return void (taskOf(getFocus()) && openTask(taskOf(getFocus())!));
  const def = panel(id);
  if (!dock || !def) return;
  const open = dock.getPanel(id);
  if (open) return open.api.setActive();
  const at = slot ?? def.defaultPosition;
  dock.addPanel({ id, component: "panel", title: def.title, params: { slot: at }, position: at === "center" ? undefined : placement(at, groupsBySlot(dock)) });
}

function openContent(c: Content, position?: { referencePanel: string; direction?: "right" }) {
  if (!dock) return;
  const open = dock.getPanel(c.id);
  if (open) {
    open.api.updateParameters(c.params);
    return open.api.setActive();
  }
  dock.addPanel({ id: c.id, component: c.kind, tabComponent: "node", title: c.id, params: c.params, position });
}

function sessionsOf(task: Addr) {
  return (client && walk(currentTree(client)).find((i) => i.addr === task)?.sessions) || [];
}

/** Focuses a task and shows it: one of its open tabs, else its newest live session, else a new-session tab. */
export function openTask(task: Addr) {
  setFocus(task);
  const mine = dock?.panels.find((p) => p.params?.task === task);
  if (mine) return mine.api.setActive();
  const session = latest(sessionsOf(task))?.addr;
  openContent(session ? sessionTab(session, task) : newTab(task));
}

/** Opens a session's tab; replacing names the tab it takes the place of, like the new-session tab it was started from. */
export function openSession(session: Addr, task: Addr, replacing?: string) {
  setFocus(session, task);
  const old = replacing ? dock?.getPanel(replacing) : undefined;
  openContent(sessionTab(session, task), old ? { referencePanel: old.id } : undefined);
  old?.api.close();
}

/** Opens a new-session tab for the focused task. */
export function newSession() {
  const task = taskOf(getFocus());
  if (task) openContent(newTab(task));
}

/** Opens an artifact's tab. */
export function openArtifact(artifact: Addr) {
  const task = taskOf(artifact);
  setFocus(artifact);
  if (task) openContent(artifactTab(artifact, task));
}

/** Opens a task's diff tab, scrolled to file when given. */
export function openDiff(task: Addr, file?: string) {
  setFocus(task);
  openContent(diffTab(task, file));
}

/** Opens a terminal's tab. */
export function openTerminal(terminal: Addr, task: Addr) {
  setFocus(terminal, task);
  openContent(terminalTab(terminal, task));
}

/** Goes to a node: opens the tab of a task, session, terminal or artifact, focuses anything else. */
export function show(addr: Addr, task?: Addr) {
  if (addr.startsWith("task:")) return openTask(addr);
  if (addr.startsWith("artifact:")) return openArtifact(addr);
  const open = addr.startsWith("session:") ? openSession : addr.startsWith("terminal:") ? openTerminal : null;
  if (!open) return setFocus(addr);
  if (task) return open(addr, task);
  setFocus(addr);
  client?.getNode(addr, 0).then((n) => typeof n.fields?.task === "string" && open(addr, n.fields.task), () => {});
}

function arrange(api: DockviewApi, name: string) {
  const focus = getFocus();
  const task = taskOf(focus);
  const active = api.activePanel?.id;
  const session = focus.startsWith("session:") ? focus : kindOf(active ?? "") === "session" ? active! : task && latest(sessionsOf(task))?.addr;
  const a = arrangement(name, task, session ?? null);
  api.clear();
  setChrome({ sidebar: a.sidebar, inspector: a.inspector });
  a.tabs.forEach((c, i) => openContent(c, i ? { referencePanel: a.tabs[0].id, direction: "right" } : undefined));
  if (a.tabs[0]) api.getPanel(a.tabs[0].id)?.api.setActive();
}

/** Switches the window to a preset: a saved layout when given, the built-in arrangement called name otherwise. */
export function applyPreset(name: string, layout?: unknown) {
  if (!dock) return;
  if (!isCurrent(layout)) return arrange(dock, layout ? "Default" : name);
  try {
    dock.fromJSON(layout.dock);
    setChrome(layout.chrome);
  } catch (e) {
    toast("error", `Layout ${name} could not be restored: ${(e as Error).message}`);
    arrange(dock, "Default");
  }
}

/** Opens a terminal in the focused task's worktree; the daemon then shows its tab. */
export async function newTerminal() {
  const task = taskOf(getFocus());
  if (!client || !task) return;
  const [r] = await client.doOps([{ target: task, action: "open-terminal" }]);
  if (!r.ok) toast("error", r.message ?? "Could not open a terminal");
}

/** Closes a tab and remembers it, so reopenTab can bring it back. */
export function closeTab(id: string) {
  const p = dock?.getPanel(id);
  if (!p) return;
  const content = kindOf(id);
  closed.push({ id, component: content ?? "panel", tabComponent: content ? "node" : undefined, title: p.title, params: p.params });
  p.api.close();
}

/** Closes the active tab. */
export function closeActive() {
  const id = dock?.activePanel?.id;
  if (id) closeTab(id);
}

/** Adds back the most recently closed tab, with its params, in the active group. */
export function reopenTab() {
  const tab = closed.pop();
  if (!dock || !tab) return;
  const open = dock.getPanel(tab.id);
  if (open) return open.api.setActive();
  dock.addPanel({ ...tab, params: tab.params as Record<string, unknown> | undefined });
}

/** Activates the n-th tab of the title-bar strip, counting from 1. */
export function focusPanel(n: number) {
  if (strip[n - 1]) dock?.getPanel(strip[n - 1].id)?.api.setActive();
}

/** Says whether the title-bar strip lists a pane's tabs in place of its own tab bar: the main window's center panes. */
const inStrip = (g: DockviewGroupPanel) => g.api.location.type === "grid";

/** Re-reads the workspace panes into the strip, and hides the tab bars of the panes the strip stands in for. */
function refreshStrip(api: DockviewApi) {
  for (const g of api.groups) if (g.header.hidden !== inStrip(g)) g.header.hidden = inStrip(g);
  panes = api.groups
    .filter(inStrip)
    .map((g) => ({ id: g.id, panels: g.panels.map((p) => p.id), shown: g.activePanel?.id }));
  strip = stripOf(panes, api.activePanel?.id);
  stripSubscribers.forEach((s) => s());
}

function onStrip(s: () => void) {
  stripSubscribers.add(s);
  return () => stripSubscribers.delete(s);
}

/** Saves the current layout now instead of after the debounce. */
export async function flushLayout() {
  await pendingSave?.();
}

function persist(api: DockviewApi, client: Client) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    pendingSave = null;
    const layout: Layout = { version: 2, dock: api.toJSON(), chrome: getChrome() };
    return client.doOps([{ target: "ui:layout", action: "save-layout", args: { layout } }]);
  };
  const schedule = () => {
    clearTimeout(timer);
    pendingSave = save;
    timer = setTimeout(save, 800);
  };
  api.onDidLayoutChange(schedule);
  onChrome(schedule);
}

const revisions = new WeakMap<object, number>();
let revisionCount = 0;

function revision(def: object): number {
  if (!revisions.has(def)) revisions.set(def, ++revisionCount);
  return revisions.get(def)!;
}

function PanelHost({ api }: IDockviewPanelProps) {
  const client = useClient();
  const def = usePanels().find((p) => p.id === api.id);
  if (!def)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
        <Puzzle className="size-5" />
        <p>
          No panel <code className="font-mono">{api.id}</code> is registered. Its plugin may still be loading, or have failed: see the
          Plugins panel.
        </p>
      </div>
    );
  const report = (e: Error) =>
    client.doOps([{ target: "ui:plugins", action: "report", args: { plugin: def.plugin, error: `panel ${def.id}: ${e.message}`, panels: [def.id] } }]);
  return (
    <ErrorBoundary key={revision(def)} title={`${def.title} failed`} onError={def.plugin ? report : undefined}>
      <def.component />
    </ErrorBoundary>
  );
}

/** The + menu at the end of the strip: a new session, terminal or artifact, or any registered panel, opened in the active pane. */
function AddMenu() {
  const task = taskOf(useFocus());
  const node = useNode(task ?? "", 0).node;
  const artifacts = (node?.fields?.artifactFiles ?? []) as Summary[];
  const canTerminal = !!node?.actions.some((a) => a.name === "open-terminal");
  const panels = usePanels();
  const keys = useKeys();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" title="Open a tab">
        <Plus className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem disabled={!task} onSelect={newSession}>
          <MessageSquarePlus /> New session <kbd className="ml-auto pl-4 text-muted-foreground">{keys["new-session"]}</kbd>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!canTerminal} onSelect={newTerminal}>
          <SquareTerminal /> New terminal <kbd className="ml-auto pl-4 text-muted-foreground">{keys["new-terminal"]}</kbd>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!artifacts.length}>
            <FileText /> Open artifact
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {artifacts.map((a) => (
              <DropdownMenuItem key={a.addr} onSelect={() => openArtifact(a.addr)}>
                {a.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {panels.length > 0 && <DropdownMenuSeparator />}
        {panels.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => openPanel(p.id, "center")}>
            <p.icon /> {p.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The tab menu: close the tab, the others or those to its right (in the strip, or in its popout), move it to a new pane beside or below, or pop it out. */
function TabMenuItems({ panel }: { panel: IDockviewPanel }) {
  const popout = panel.api.location.type === "popout";
  const ids = popout ? panel.group.panels.map((p) => p.id) : strip.map((t) => t.id);
  const alone = panel.group.panels.length < 2;
  return (
    <>
      <ContextMenuItem onSelect={() => closeTab(panel.id)}>Close</ContextMenuItem>
      <ContextMenuItem disabled={ids.length < 2} onSelect={() => othersOf(ids, panel.id).forEach(closeTab)}>
        Close others
      </ContextMenuItem>
      <ContextMenuItem disabled={!rightOf(ids, panel.id).length} onSelect={() => rightOf(ids, panel.id).forEach(closeTab)}>
        Close to the right
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={alone} onSelect={() => panel.api.moveTo({ group: panel.group, position: "right" })}>
        Split right
      </ContextMenuItem>
      <ContextMenuItem disabled={alone} onSelect={() => panel.api.moveTo({ group: panel.group, position: "bottom" })}>
        Split down
      </ContextMenuItem>
      <ContextMenuItem disabled={popout} onSelect={() => dock?.addPopoutGroup(panel, { popoutUrl: "/popout.html" })}>
        Pop out
      </ContextMenuItem>
    </>
  );
}

const icons: Record<Kind, typeof FileText> = { session: MessageSquare, new: MessageSquarePlus, artifact: FileText, diff: GitCompare, terminal: SquareTerminal };

/** A tab's kind icon, status dot for a session and title: its node's title, which it also gives the panel, or a tool panel's own. */
function TabLabel({ panel }: { panel: IDockviewPanel }) {
  const kind = kindOf(panel.id);
  const task = (panel.params as Params | undefined)?.task ?? "";
  const own = useNode(kind && kind !== "diff" && kind !== "new" ? panel.id : task, 0).node;
  const taskNode = useNode(task, 0).node;
  const tool = usePanels().find((p) => p.id === panel.id);
  const title = kind ? { session: own?.title, artifact: own?.title, terminal: own?.title, new: "New session", diff: taskNode && `Changes · ${taskNode.title}` }[kind] : panel.title;
  useEffect(() => {
    if (title && title !== panel.api.title) panel.api.setTitle(title);
  }, [panel, title]);
  const Icon = kind ? icons[kind] : (tool?.icon ?? Puzzle);
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      {kind === "session" && <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", statusDot[String(own?.fields?.status)])} />}
      <span className="truncate" title={taskNode ? `${taskNode.title} (${task})` : task || undefined}>
        {title ?? panel.title}
      </span>
    </>
  );
}

/** A tab: label and close button, middle-click closes, right-click opens the tab menu; state styles it in the strip. */
function Tab({ panel, state, className, ...rest }: { panel: IDockviewPanel; state?: TabState } & HTMLAttributes<HTMLDivElement>) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="tab"
          aria-selected={state === "active"}
          data-state={state}
          onAuxClick={(e) => e.button === 1 && closeTab(panel.id)}
          className={cn("group flex h-full min-w-0 items-center gap-1.5 pl-2.5 pr-1", className)}
          {...rest}
        >
          <TabLabel panel={panel} />
          <button
            className={cn("shrink-0 rounded p-0.5 text-muted-foreground opacity-0 hover:bg-background hover:text-foreground group-hover:opacity-100", state === "active" && "opacity-100")}
            title="Close"
            onClick={(e) => {
              e.stopPropagation();
              closeTab(panel.id);
            }}
          >
            <X className="size-3" />
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <TabMenuItems panel={panel} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The tab dockview draws in a popped-out window's own header. */
function HeaderTab({ api, containerApi }: IDockviewPanelHeaderProps) {
  const panel = containerApi.getPanel(api.id);
  return panel ? <Tab panel={panel} /> : null;
}

const dragged = "application/x-layer8-tab";

function StripTab({ id, state }: { id: string; state: TabState }) {
  const panel = dock?.getPanel(id);
  if (!panel) return null;
  return (
    <Tab
      panel={panel}
      state={state}
      draggable
      onClick={() => panel.api.setActive()}
      onDragStart={(e) => e.dataTransfer.setData(dragged, id)}
      onDragOver={(e) => e.dataTransfer.types.includes(dragged) && e.preventDefault()}
      onDrop={(e) => {
        const from = dock?.getPanel(e.dataTransfer.getData(dragged));
        const r = e.currentTarget.getBoundingClientRect();
        if (!from || from.id === id) return;
        const to = dropAt(panes, from.id, id, e.clientX > r.left + r.width / 2);
        from.api.moveTo({ group: dock!.getGroup(to.group) as DockviewGroupPanel, index: to.index });
      }}
      className={cn(
        "h-7 max-w-52 shrink-0 rounded-md text-[12px] text-muted-foreground hover:bg-muted/60",
        state === "active" && "bg-muted text-foreground hover:bg-muted",
        state === "visible" && "text-foreground ring-1 ring-border ring-inset",
      )}
    />
  );
}

/** The title-bar tab strip: every workspace tab, pane by pane, scrolling sideways, then the + menu; its empty room drags the window. */
export function Strip() {
  const tabs = useSyncExternalStore(onStrip, () => strip);
  const ref = useRef<HTMLDivElement>(null);
  const active = tabs.find((t) => t.state === "active")?.id;
  useEffect(() => {
    ref.current?.querySelector('[data-state="active"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <div ref={ref} role="tablist" aria-label="Tabs" data-tauri-drag-region className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t) => (
          <StripTab key={t.id} {...t} />
        ))}
      </div>
      <AddMenu />
    </div>
  );
}

function Watermark() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
      <p>Pick a task or session on the left to open it here.</p>
      <p className="text-[12px]">Artifacts and changes open from the inspector on the right; ⌘K does everything else.</p>
    </div>
  );
}

function guarded(title: string, Body: FunctionComponent<IDockviewPanelProps<Params>>) {
  return (props: IDockviewPanelProps<Params>) => (
    <ErrorBoundary title={`${title} failed`}>
      <Body {...props} />
    </ErrorBoundary>
  );
}

const components = {
  panel: PanelHost,
  session: guarded("Session", ({ api, params }) => <SessionTab key={api.id} session={api.id} task={params.task} />),
  new: guarded("New session", ({ params }) => <SessionTab key={params.task} session={null} task={params.task} />),
  artifact: guarded("Artifact", ({ api, params }) => <ArtifactTab key={api.id} addr={api.id} task={params.task} />),
  terminal: guarded("Terminal", ({ api }) => <TerminalView key={api.id} addr={api.id} onClosed={() => api.close()} />),
  diff: guarded("Changes", ({ params }) => <Changes key={params.task} addr={params.task} file={params.file} at={params.at} />),
};

const tabComponents = { node: HeaderTab };

/** The center workspace: content tabs restored from ui:layout, or the Default preset, saved there as they change. */
export function Dock() {
  const c = useClient();
  return (
    <DockviewReact
      theme={{ ...themeAbyssSpaced, name: "layer8", gap: 6 }}
      components={components}
      tabComponents={tabComponents}
      defaultTabComponent={HeaderTab}
      watermarkComponent={Watermark}
      onReady={async ({ api }) => {
        dock = api;
        client = c;
        const refresh = () => refreshStrip(api);
        [api.onDidAddPanel, api.onDidRemovePanel, api.onDidMovePanel, api.onDidActivePanelChange, api.onDidAddGroup, api.onDidRemoveGroup, api.onDidLayoutChange].forEach(
          (on) => on(refresh),
        );
        api.onDidActivePanelChange(({ panel }) => {
          const addr = panel && focusOf(panel.id, panel.params);
          if (addr) setFocus(addr, panel.params?.task);
        });
        const saved = await c.getNode("ui:layout", 0).then(
          (n) => n.fields?.layout,
          () => null,
        );
        applyPreset("saved", saved ?? undefined);
        persist(api, c);
      }}
    />
  );
}
