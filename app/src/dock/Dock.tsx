import {
  DockviewDefaultTab,
  DockviewReact,
  themeAbyssSpaced,
  type DockviewApi,
  type DockviewGroupPanel,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { ExternalLink, FileText, GitCompare, MessageSquare, MessageSquarePlus, Plus, Puzzle, SquareTerminal } from "lucide-react";
import { useEffect, type FunctionComponent, type ReactNode } from "react";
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
import { closedStack, othersOf, rightOf } from "./tabs";

let dock: DockviewApi | null = null;
let client: Client | null = null;
let pendingSave: (() => Promise<unknown>) | null = null;
const closed = closedStack();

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

/** Activates the n-th tab of the workspace, counting from 1. */
export function focusPanel(n: number) {
  dock?.panels[n - 1]?.api.setActive();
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

function PopoutAction({ containerApi, group, api }: IDockviewHeaderActionsProps) {
  if (api.location.type === "popout") return null;
  return (
    <button
      className="flex h-full items-center px-2 text-muted-foreground hover:text-foreground"
      title="Open in its own window"
      onClick={() => containerApi.addPopoutGroup(group, { popoutUrl: "/popout.html" })}
    >
      <ExternalLink className="size-3.5" />
    </button>
  );
}

function AddMenu({ group }: IDockviewHeaderActionsProps) {
  const task = taskOf(useFocus());
  const node = useNode(task ?? "", 0).node;
  const artifacts = (node?.fields?.artifactFiles ?? []) as Summary[];
  const canTerminal = !!node?.actions.some((a) => a.name === "open-terminal");
  const panels = usePanels();
  const keys = useKeys();
  const inGroup = (run: () => void) => () => {
    group.api.setActive();
    run();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-full items-center px-2 text-muted-foreground hover:text-foreground" title="Open a tab">
        <Plus className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem disabled={!task} onSelect={inGroup(newSession)}>
          <MessageSquarePlus /> New session <kbd className="ml-auto pl-4 text-muted-foreground">{keys["new-session"]}</kbd>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!canTerminal} onSelect={inGroup(newTerminal)}>
          <SquareTerminal /> New terminal <kbd className="ml-auto pl-4 text-muted-foreground">{keys["new-terminal"]}</kbd>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!artifacts.length}>
            <FileText /> Open artifact
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {artifacts.map((a) => (
              <DropdownMenuItem key={a.addr} onSelect={inGroup(() => openArtifact(a.addr))}>
                {a.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {panels.length > 0 && <DropdownMenuSeparator />}
        {panels.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={inGroup(() => openPanel(p.id, "center"))}>
            <p.icon /> {p.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The right-click menu of a tab: close it, others or those to its right, move it to a new group beside or below, or pop it out. */
function TabMenu({ api, containerApi, children }: Pick<IDockviewPanelHeaderProps, "api" | "containerApi"> & { children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="flex h-full">{children}</div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <TabMenuItems api={api} containerApi={containerApi} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function TabMenuItems({ api, containerApi }: Pick<IDockviewPanelHeaderProps, "api" | "containerApi">) {
  const ids = api.group.panels.map((p) => p.id);
  const alone = ids.length < 2;
  return (
    <>
      <ContextMenuItem onSelect={() => closeTab(api.id)}>Close</ContextMenuItem>
      <ContextMenuItem disabled={alone} onSelect={() => othersOf(ids, api.id).forEach(closeTab)}>
        Close others
      </ContextMenuItem>
      <ContextMenuItem disabled={!rightOf(ids, api.id).length} onSelect={() => rightOf(ids, api.id).forEach(closeTab)}>
        Close to the right
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem disabled={alone} onSelect={() => api.moveTo({ group: api.group, position: "right" })}>
        Split right
      </ContextMenuItem>
      <ContextMenuItem disabled={alone} onSelect={() => api.moveTo({ group: api.group, position: "bottom" })}>
        Split down
      </ContextMenuItem>
      <ContextMenuItem disabled={api.location.type === "popout"} onSelect={() => containerApi.addPopoutGroup(containerApi.getPanel(api.id)!, { popoutUrl: "/popout.html" })}>
        Pop out
      </ContextMenuItem>
    </>
  );
}

/** The tab of a registered tool panel, with the tab menu. */
function ToolTab(props: IDockviewPanelHeaderProps) {
  return (
    <TabMenu {...props}>
      <DockviewDefaultTab {...props} closeActionOverride={() => closeTab(props.api.id)} />
    </TabMenu>
  );
}

const icons: Record<Kind, typeof FileText> = { session: MessageSquare, new: MessageSquarePlus, artifact: FileText, diff: GitCompare, terminal: SquareTerminal };

/** The tab of a session, artifact, terminal or diff: kind icon, status dot for a session, node title, and its task as tooltip. */
function NodeTab(props: IDockviewPanelHeaderProps<Params>) {
  const { api, params } = props;
  const kind = kindOf(api.id) ?? "artifact";
  const own = useNode(kind === "diff" || kind === "new" ? params.task : api.id, 0).node;
  const task = useNode(params.task, 0).node;
  const title = { session: own?.title, artifact: own?.title, terminal: own?.title, new: "New session", diff: task && `Changes · ${task.title}` }[kind];
  useEffect(() => {
    if (title && title !== api.title) api.setTitle(title);
  }, [api, title]);
  const Icon = icons[kind];
  return (
    <TabMenu {...props}>
      <div className="flex h-full items-center gap-1.5 pl-2.5" title={task ? `${task.title} (${params.task})` : params.task}>
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        {kind === "session" && <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", statusDot[String(own?.fields?.status)])} />}
        <DockviewDefaultTab {...props} closeActionOverride={() => closeTab(api.id)} />
      </div>
    </TabMenu>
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

const tabComponents = { node: NodeTab };

/** The center workspace: content tabs restored from ui:layout, or the Default preset, saved there as they change. */
export function Dock() {
  const c = useClient();
  return (
    <DockviewReact
      theme={{ ...themeAbyssSpaced, name: "layer8", gap: 6 }}
      components={components}
      tabComponents={tabComponents}
      defaultTabComponent={ToolTab}
      watermarkComponent={Watermark}
      leftHeaderActionsComponent={AddMenu}
      rightHeaderActionsComponent={PopoutAction}
      onReady={async ({ api }) => {
        dock = api;
        client = c;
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
