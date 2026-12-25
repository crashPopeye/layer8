import {
  DockviewReact,
  getPanelData,
  themeAbyssSpaced,
  type AddPanelPositionOptions,
  type DockviewApi,
  type DockviewGroupPanel,
  type IDockviewHeaderActionsProps,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { ArrowLeft, FileText, GitCompare, MessageSquare, MessageSquarePlus, Plus, Puzzle, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type FunctionComponent, type HTMLAttributes, type PointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ErrorBoundary } from "@/components/error-card";
import { TerminalView } from "@/components/terminal";
import { Button } from "@/components/ui/button";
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
import { editable, overlayOpen } from "@/lib/editable";
import { useKeys } from "@/lib/keymap";
import { getFocus, setFocus, taskOf, useFocus } from "@/lib/focus";
import { lastSession, rememberSession } from "@/lib/last-session";
import { useClient, useNode } from "@/lib/react";
import { whenInSight } from "@/lib/sight";
import type { Addr, Client, Summary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ArtifactTab } from "@/panels/artifacts";
import { Changes } from "@/panels/changes";
import { SessionTab, statusDot } from "@/panels/session";
import { DraftTask } from "@/panels/session/draft";
import { hideTerminal, paneOf, showTerminal } from "@/panels/session/terminal-store";
import { latest, walk } from "@/panels/tasks/tree";
import { currentTree, useTree } from "@/panels/tasks/use-tree";
import { FirstRun } from "@/panels/welcome";
import { getChrome, onChrome, setChrome } from "@/shell/chrome";
import { toast } from "@/shell/Toasts";
import { areaOf, dropArea, placeIn, rightColumn, type Area, type GridNode } from "./columns";
import {
  arrangement,
  diffView,
  draftTab,
  focusOf,
  inspectorTools,
  isCurrent,
  keptViews,
  kindOf,
  returnTo,
  taskTab,
  terminalTab,
  viewKey,
  type Content,
  type Layout,
  type Origin,
  type Params,
  type View,
} from "./content";
import { pinnable, usePins } from "./pins";
import { panel, usePanels, type Slot } from "./registry";
import { closedStack, othersOf, rightOf, stripDrop, stripOf, stripPoint, zoneAt, type StripGroup, type TabState } from "./tabs";

let dock: DockviewApi | null = null;
let client: Client | null = null;
let pendingSave: (() => Promise<unknown>) | null = null;
const closed = closedStack();
let panes: StripGroup[] = [];
let strip: ReturnType<typeof stripOf> = [];
const stripSubscribers = new Set<() => void>();

let right = new Set<string>();
const lastActive: Partial<Record<Area, string>> = {};
let lastContent = "";
const hiddenSizes = new Map<string, { width: number; height: number }>();
const rightWidth = 380;

/** Says whether a group is in the main window's center column, whose tabs the title-bar strip lists, as opposed to the right column or a popout. */
export function isCenter(g: DockviewGroupPanel) {
  return g.api.location.type === "grid" && !right.has(g.id);
}

function areaOfGroup(g: DockviewGroupPanel): Area {
  return right.has(g.id) ? "right" : "center";
}

function groupsOf(api: DockviewApi, area: Area) {
  return api.groups.filter((g) => g.api.location.type === "grid" && areaOfGroup(g) === area);
}

function groupFor(api: DockviewApi, area: Area): DockviewGroupPanel {
  const groups = groupsOf(api, area);
  const found = groups.find((g) => g.id === lastActive[area]) ?? groups[0];
  if (found) return found;
  const made = api.addGroup({ direction: area === "right" ? "right" : "left" });
  if (area === "right") {
    right.add(made.id);
    requestAnimationFrame(() => made.api.setSize({ width: rightWidth }));
  }
  return made;
}

function areasOf(id: string) {
  return panel(id)?.areas;
}

function allowed(id: string, area: Area) {
  return placeIn(areasOf(id), area) === area;
}

/** Moves every panel sitting outside the areas it may be in back into the first one it may. */
function enforce(api: DockviewApi) {
  for (const p of api.panels) {
    const areas = areasOf(p.id);
    if (!areas || (p.group.api.location.type === "grid" && areas.includes(areaOfGroup(p.group)))) continue;
    p.api.moveTo({ group: groupFor(api, placeIn(areas, "center")) });
  }
}

/** Re-derives the right column from the grid, keeps a center group beside it, and closes the toggle once it is empty. */
function regroup(api: DockviewApi) {
  const grid = api.toJSON().grid;
  right = new Set(rightColumn(grid.root as GridNode, String(grid.orientation) === "HORIZONTAL", right));
  if (right.size && !groupsOf(api, "center").length) {
    api.addGroup({ direction: "left" });
    groupsOf(api, "right")[0].api.setSize({ width: rightWidth });
  }
  if (!right.size && getChrome().inspector) setChrome({ inspector: false });
  enforce(api);
}

/** Shows or hides the right column to match the toggle, opening the default tools there when it has none. */
function syncRight(api: DockviewApi) {
  const show = getChrome().inspector;
  const groups = groupsOf(api, "right");
  if (show && !groups.length) return inspectorTools.forEach((id) => openPanel(id, "right"));
  const toggled = groups.filter((g) => g.api.isVisible !== show);
  if (!show) toggled.forEach((g) => hiddenSizes.set(g.id, { width: g.width, height: g.height }));
  toggled.forEach((g) => g.api.setVisible(show));
  if (!show) return;
  for (const g of toggled) {
    const size = hiddenSizes.get(g.id);
    if (size) g.api.setSize(size);
    hiddenSizes.delete(g.id);
  }
}

/** Shows a registered panel, in its default area or the one slot names; tasks and session stand for the sidebar and the focused task's chat. */
export function openPanel(id: string, slot?: Slot) {
  if (id === "tasks") return setChrome({ sidebar: true });
  if (id === "session") return void (taskOf(getFocus()) && openTask(taskOf(getFocus())!));
  const def = panel(id);
  if (!dock || !def) return;
  const open = dock.getPanel(id);
  const area = open ? areaOfGroup(open.group) : placeIn(def.areas, areaOf(slot ?? def.defaultPosition));
  if (!open) dock.addPanel({ id, component: "panel", title: def.title, position: { referenceGroup: groupFor(dock, area) } });
  else open.api.setActive();
  if (area === "right") setChrome({ inspector: true });
}

/** Moves a tab to the other column: into its last active group, or a new one. */
export function moveTab(id: string, area: Area) {
  const p = dock?.getPanel(id);
  if (!dock || !p || !allowed(id, area)) return;
  p.api.moveTo({ group: groupFor(dock, area) });
  if (area === "right") setChrome({ inspector: true });
}

/** The session a view opened now comes from: the focused one, else the one the last active content tab shows or was itself opened from. */
function origin(): Origin | undefined {
  const focus = getFocus();
  const task = taskOf(focus);
  if (task && focus.startsWith("session:")) return { task, session: focus };
  const last = dock?.getPanel(lastContent)?.params as Params | undefined;
  return last?.view?.kind === "session" ? { task: last.task, session: last.view.addr } : last?.from;
}

function openContent(c: Content, at: Area | AddPanelPositionOptions = "center", from?: Origin) {
  if (!dock) return;
  const params = { ...c.params, from };
  const open = dock.getPanel(c.id);
  if (open) {
    open.api.updateParameters(params);
    return open.api.setActive();
  }
  dock.addPanel({ id: c.id, component: c.kind, tabComponent: "node", title: c.id, params, position: typeof at === "string" ? { referenceGroup: groupFor(dock, at) } : at });
  if (at === "right") setChrome({ inspector: true });
}

function sessionsOf(task: Addr) {
  return (client && walk(currentTree(client)).find((i) => i.addr === task)?.sessions) || [];
}

async function liveSessionsOf(task: Addr): Promise<Summary[]> {
  if (!client) return [];
  return client.getNode(task, 1).then(
    (n) => (n.children ?? []).filter((c) => c.kind === "session"),
    () => sessionsOf(task),
  );
}

function focusComposer(tab: string) {
  requestAnimationFrame(() => {
    const boxes = dock?.getPanel(tab)?.view.content.element.querySelectorAll<HTMLElement>('textarea[aria-label="Message"]') ?? [];
    const box = [...boxes].find((t) => !t.closest("[inert]"));
    whenInSight(box, () => box?.focus());
  });
}

/** Focuses the composer of the active tab when it is a task's tab, and says whether it was one. */
export function focusActiveComposer() {
  const id = dock?.activePanel?.id;
  if (!id || kindOf(id) !== "task") return false;
  focusComposer(id);
  return true;
}

const interactive = "button, a, summary, [role=button], [role=menuitem], [role=option], [role=tab], [role=checkbox], [role=switch]";
// A list row the vim keys moved to and that is not open yet: ⏎ opens it (lib/nav) instead.
const unopenedRow = '[data-nav-item]:not([aria-selected="true"])';

/** ⏎ outside any input, control, unopened list row, dialog or menu goes to the active task's composer. */
function onEnter(e: KeyboardEvent) {
  if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented || editable(e.target)) return;
  if ((e.target instanceof Element && e.target.closest(`${interactive}, ${unopenedRow}`)) || overlayOpen()) return;
  if (focusActiveComposer()) e.preventDefault();
}

/** Shows view in a task's tab, opening the tab where at says when it is not open yet; from is the session it goes back to. */
function openView(task: Addr, view: View, at: Area | AddPanelPositionOptions = "center", from?: Origin) {
  openContent(taskTab(task, view), at, from);
  if (view.kind === "session") rememberSession(task, view.addr);
}

/** The chat a task shows by default: its last-opened session, else its newest live one, else a new session. */
async function chatView(task: Addr): Promise<View> {
  const sessions = await liveSessionsOf(task);
  const session = sessions.find((s) => s.addr === lastSession(task))?.addr ?? latest(sessions)?.addr;
  return session ? { kind: "session", addr: session } : { kind: "new" };
}

/** Focuses a task and shows its tab: as it is when open, else on its chat. */
export async function openTask(task: Addr) {
  const open = dock?.getPanel(task);
  const from = origin();
  setFocus(focusOf(task, open?.params) ?? task, task);
  if (open) return open.api.setActive();
  const view = await chatView(task);
  openView(task, view, "center", from);
  if (view.kind === "session") setFocus(view.addr, task);
  focusComposer(task);
}

/** Shows a session in its task's tab; replacing names the tab it takes the place of, like the draft it was started from. */
export function openSession(session: Addr, task: Addr, replacing?: string) {
  setFocus(session, task);
  const old = replacing ? dock?.getPanel(replacing) : undefined;
  openView(task, { kind: "session", addr: session }, old ? { referencePanel: old.id } : "center");
  old?.api.close();
}

/** Shows a new session in the focused task's tab, opening the tab in the center unless another area is given. */
export function newSession(area: Area = "center") {
  const task = taskOf(getFocus());
  if (!task) return;
  const from = origin();
  setFocus(task);
  openView(task, { kind: "new" }, area, from);
}

/** Opens the draft tab of a new task in a project, with the focus in its composer. */
export function newDraft(project: Addr) {
  const from = origin();
  setFocus(project);
  openContent(draftTab(project), "center", from);
  focusComposer(draftTab(project).id);
}

/** Shows an artifact in its task's tab, opening the tab in the center unless another area is given. */
export function openArtifact(artifact: Addr, area: Area = "center") {
  const task = taskOf(artifact);
  const from = origin();
  setFocus(artifact);
  if (task) openView(task, { kind: "artifact", addr: artifact }, area, from);
}

/** Shows a task's changes in its tab, scrolled to file when given. */
export function openDiff(task: Addr, file?: string) {
  const from = origin();
  setFocus(task);
  openView(task, diffView(file), "center", from);
}

/** Shows a terminal in its task's chat pane and opens the task, or in its own tab when it belongs to no task. */
export function openTerminal(terminal: Addr, task: Addr) {
  if (!task) return openContent(terminalTab(terminal), "center", origin());
  showTerminal(task, terminal);
  return openTask(task);
}

/** Goes to a node: opens a task's tab, on the session or artifact when given one, a terminal in its task's chat pane, focuses anything else. */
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
  const view = (api.activePanel?.params as Params | undefined)?.view;
  const session = focus.startsWith("session:") ? focus : view?.kind === "session" ? view.addr : task && latest(sessionsOf(task))?.addr;
  const a = arrangement(name, task, session ?? null);
  const from = origin();
  api.clear();
  right = new Set();
  a.tabs.forEach((c) => openContent(c, "center", from));
  inspectorTools.forEach((id) => openPanel(id, "right"));
  api.getPanel(inspectorTools[0])?.api.setActive();
  if (a.tabs[0]) api.getPanel(a.tabs[0].id)?.api.setActive();
  setChrome({ sidebar: a.sidebar, inspector: a.inspector });
}

/** Switches the window to a preset: a saved layout when given, the built-in arrangement called name otherwise. */
export function applyPreset(name: string, layout?: unknown) {
  if (!dock) return;
  if (!isCurrent(layout)) return arrange(dock, layout ? "Default" : name);
  try {
    right = new Set(layout.right);
    lastContent = "";
    dock.fromJSON(layout.dock);
    lastContent ||= groupsOf(dock, "center").flatMap((g) => [g.activePanel, ...g.panels]).find((p) => p && kindOf(p.id))?.id ?? "";
    enforce(dock);
    setChrome(layout.chrome);
  } catch (e) {
    toast("error", `Layout ${name} could not be restored: ${(e as Error).message}`);
    arrange(dock, "Default");
  }
}

async function openTerminalIn(task: Addr) {
  const [r] = await client!.doOps([{ target: task, action: "open-terminal" }]);
  if (!r.ok) toast("error", r.message ?? "Could not open a terminal");
}

/** Opens a terminal in the focused task's worktree; the daemon then shows it in the task's chat pane. */
export async function newTerminal() {
  const task = taskOf(getFocus());
  if (client && task) await openTerminalIn(task);
}

/** Hides a task's terminal pane, or shows it with the task's first terminal, opening one when it has none; the task defaults to the focused one. */
export async function toggleTerminal(task = taskOf(getFocus())) {
  if (!client || !task) return;
  if (paneOf(task)) return hideTerminal(task);
  const first = (await client.getNode(task, 1)).children.find((c) => c.kind === "terminal");
  if (first) return showTerminal(task, first.addr);
  await openTerminalIn(task);
}

/** Closes a tab and remembers it, so reopenTab can bring it back. */
export function closeTab(id: string) {
  const p = dock?.getPanel(id);
  if (!p) return;
  const content = kindOf(id);
  closed.push({ id, component: content ?? "panel", tabComponent: content ? "node" : undefined, title: p.title, params: p.params });
  p.api.close();
}

/** Closes every content tab that belongs to one of tasks. */
export function closeTabsOf(tasks: Addr[]) {
  dock?.panels.filter((p) => tasks.includes(p.params?.task)).forEach((p) => p.api.close());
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
  const areas = areasOf(tab.id);
  const position = areas && { referenceGroup: groupFor(dock, placeIn(areas, dock.activeGroup ? areaOfGroup(dock.activeGroup) : "center")) };
  dock.addPanel({ ...tab, params: tab.params as Record<string, unknown> | undefined, ...(position && { position }) });
}

/** The content element of the shown tab of every visible grid group of the main window. */
export function groupPanes(): HTMLElement[] {
  return (dock?.groups ?? [])
    .filter((g) => g.api.location.type === "grid" && g.api.isVisible)
    .flatMap((g) => g.activePanel?.view.content.element ?? []);
}

/** The content element of the dock's active tab, or null. */
export function activePane(): HTMLElement | null {
  return dock?.activePanel?.view.content.element ?? null;
}

/** Shows the next (1) or previous (-1) tab of the visible grid group that shows pane, going round at the ends, and returns its content element; null when pane is not the shown tab of one, or is alone in it. */
export function cycleTab(pane: Element, by: 1 | -1): HTMLElement | null {
  const group = dock?.groups.find((g) => g.api.location.type === "grid" && g.api.isVisible && g.activePanel?.view.content.element === pane);
  if (!group?.activePanel || group.panels.length < 2) return null;
  const at = group.panels.indexOf(group.activePanel);
  const next = group.panels[(at + by + group.panels.length) % group.panels.length];
  next.api.setActive();
  return next.view.content.element;
}

/** Activates the n-th tab of the title-bar strip, counting from 1. */
export function focusPanel(n: number) {
  if (strip[n - 1]) dock?.getPanel(strip[n - 1].id)?.api.setActive();
}

/** Re-reads the workspace panes into the strip, notes the active content tab, and hides the tab bars of the panes the strip stands in for. */
function refreshStrip(api: DockviewApi) {
  if (api.activePanel && kindOf(api.activePanel.id)) lastContent = api.activePanel.id;
  for (const g of api.groups) if (g.header.hidden !== isCenter(g)) g.header.hidden = isCenter(g);
  panes = api.groups
    .filter(isCenter)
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
    const layout: Layout = { version: 4, dock: api.toJSON(), chrome: getChrome(), right: [...right] };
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

/** The + menu of the strip or of a right-column group: a new session, terminal or artifact, or any registered panel, opened in the center or in that group. */
function AddMenu({ group }: { group?: DockviewGroupPanel }) {
  const area = group ? areaOfGroup(group) : "center";
  const inGroup = (run: () => void) => () => {
    if (group) lastActive[area] = group.id;
    run();
  };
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
        <DropdownMenuItem disabled={!task} onSelect={inGroup(() => newSession(area))}>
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
              <DropdownMenuItem key={a.addr} onSelect={inGroup(() => openArtifact(a.addr, area))}>
                {a.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {panels.length > 0 && <DropdownMenuSeparator />}
        {panels.filter((p) => placeIn(p.areas, area) === area).map((p) => (
          <DropdownMenuItem key={p.id} onSelect={inGroup(() => openPanel(p.id, area))}>
            <p.icon /> {p.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The tab menu: close the tab, the others or those to its right (in the strip, or in its own group), move it to a new pane beside or below or to the other column, pop it out, or pin its panel to the sidebar menu. */
function TabMenuItems({ panel }: { panel: IDockviewPanel }) {
  const popout = panel.api.location.type === "popout";
  const other: Area = areaOfGroup(panel.group) === "right" ? "center" : "right";
  const ids = isCenter(panel.group) ? strip.map((t) => t.id) : panel.group.panels.map((p) => p.id);
  const alone = panel.group.panels.length < 2;
  const { pins, pin } = usePins();
  const pinned = pins.includes(panel.id);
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
      <ContextMenuItem disabled={popout || !allowed(panel.id, other)} onSelect={() => moveTab(panel.id, other)}>
        {other === "right" ? "Move to the right" : "Move to the center"}
      </ContextMenuItem>
      <ContextMenuItem disabled={popout || !!areasOf(panel.id)} onSelect={() => dock?.addPopoutGroup(panel, { popoutUrl: "/popout.html" })}>
        Pop out
      </ContextMenuItem>
      {pinnable(panel.id) && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => pin(panel.id, !pinned)}>{pinned ? "Unpin from sidebar" : "Pin to sidebar"}</ContextMenuItem>
        </>
      )}
    </>
  );
}

const viewIcons: Record<View["kind"], typeof FileText> = { session: MessageSquare, new: MessageSquarePlus, artifact: FileText, diff: GitCompare, terminal: SquareTerminal };

/** A tab's icon, status dot for a session and title: a task's title followed by what its tab shows, a draft's or terminal's own, or a tool panel's; it also gives the panel its title. */
function TabLabel({ panel }: { panel: IDockviewPanel }) {
  const kind = kindOf(panel.id);
  const { task = "", view } = (panel.params ?? {}) as Partial<Params>;
  const own = useNode(kind === "terminal" ? panel.id : view && "addr" in view ? view.addr : "", 0).node;
  const taskNode = useNode(task, 0).node;
  const tool = usePanels().find((p) => p.id === panel.id);
  const title = kind ? { task: taskNode?.title, draft: "New task", terminal: own?.title }[kind] : panel.title;
  const shows = view && (view.kind === "new" ? "New session" : view.kind === "diff" ? "Changes" : own?.title);
  useEffect(() => {
    if (title && title !== panel.api.title) panel.api.setTitle(title);
  }, [panel, title]);
  const Icon = view ? viewIcons[view.kind] : kind === "draft" ? MessageSquarePlus : kind === "terminal" ? SquareTerminal : (tool?.icon ?? Puzzle);
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-muted-foreground group-data-[state=active]:text-primary" />
      {view?.kind === "session" && <span className={cn("size-[7px] shrink-0 rounded-full bg-muted-foreground", statusDot[String(own?.fields?.status)])} />}
      <span className="truncate" title={taskNode ? `${taskNode.title} (${task})` : task || undefined}>
        {title ?? panel.title}
        {shows && <span className="text-muted-foreground"> · {shows}</span>}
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

/** The tab dockview draws in the header of a right-column group or a popped-out window. */
function HeaderTab({ api, containerApi }: IDockviewPanelHeaderProps) {
  const panel = containerApi.getPanel(api.id);
  return panel ? <Tab panel={panel} /> : null;
}

/** A tab drag in flight: the dragged tab, where the pointer is and what it would drop on. */
interface Drag {
  id: string;
  x: number;
  y: number;
  target: Target | null;
}

type Target = { kind: "strip"; over: string | null; after: boolean; marker: number } | { kind: "group"; group: DockviewGroupPanel; zone: "bottom" | "center" };

let dockDragging: string | null = null;
let draggedLately = false;

function StripTab({ id, state, onPointerDown }: { id: string; state: TabState; onPointerDown: (e: PointerEvent<HTMLDivElement>) => void }) {
  const panel = dock?.getPanel(id);
  if (!panel) return null;
  return (
    <Tab
      panel={panel}
      state={state}
      onClick={() => !draggedLately && panel.api.setActive()}
      onPointerDown={onPointerDown}
      data-id={id}
      className={cn(
        "relative max-w-52 shrink-0 rounded-t-md text-[12px] text-muted-foreground select-none hover:bg-muted/40 hover:text-foreground",
        "after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full",
        state === "active" &&
          "bg-linear-to-t from-primary/20 to-transparent font-medium text-foreground after:bg-primary after:shadow-[0_0_10px_var(--primary)] hover:bg-transparent",
        state === "visible" && "text-foreground/85 after:bg-primary/35",
      )}
    />
  );
}

/** Where the strip would put id dropped at x: the tab it lands by and the marker's offset in the tablist, or null when id may not sit in the center. */
function stripTarget(id: string, list: HTMLElement, x: number): Target | null {
  if (!allowed(id, "center")) return null;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const rects = tabs.map((t) => ({ id: t.dataset.id!, left: t.getBoundingClientRect().left, right: t.getBoundingClientRect().right }));
  const { over, after } = stripPoint(rects, x);
  const at = tabs.find((t) => t.dataset.id === over) ?? tabs[tabs.length - 1];
  return { kind: "strip", over, after, marker: at ? at.offsetLeft + (after || !over ? at.offsetWidth : 0) : 0 };
}

/** The workspace pane at a point that would take id, and whether in its lower band; a tab's content is drawn over its pane, not in it, so el is looked up in the tabs first. */
function groupTarget(id: string, el: Element, y: number): Target | null {
  const group = dock?.panels.find((p) => p.view.content.element.contains(el))?.group ?? dock?.groups.find((g) => g.element.contains(el));
  if (!group || group.api.location.type !== "grid") return null;
  const { top, bottom } = group.element.getBoundingClientRect();
  const zone = zoneAt(top, bottom, y);
  return allowed(id, dropArea(areaOfGroup(group), "content", zone)!) ? { kind: "group", group, zone } : null;
}

/** Moves id where target says. */
function dropOn(id: string, target: Target) {
  const p = dock?.getPanel(id);
  if (!p) return;
  if (target.kind === "group") return p.api.moveTo(target.zone === "bottom" ? { group: target.group, position: "bottom" } : { group: target.group });
  if (target.over === id) return;
  const to = stripDrop(panes, id, target.over, target.after);
  p.api.moveTo({ group: dock!.getGroup(to.group) as DockviewGroupPanel, index: to.index });
}

/**
 * Drags a strip tab with pointer events onto the strip or a pane, and drops dockview's own tab drags on the strip;
 * returns the drag in flight and the pointerdown handler of strip tabs.
 */
function useStripDrag(host: RefObject<HTMLDivElement | null>, list: RefObject<HTMLDivElement | null>) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const source = useRef<{ id: string; x: number; y: number; started: boolean; tab?: HTMLElement; pointer?: number } | null>(null);
  useEffect(() => {
    const targetAt = (id: string, x: number, y: number, panes: boolean) => {
      const el = document.elementFromPoint(x, y);
      if (!el || !list.current) return null;
      if (host.current?.contains(el)) return stripTarget(id, list.current, x);
      return panes ? groupTarget(id, el, y) : null;
    };
    const end = () => {
      source.current = null;
      dockDragging = null;
      setDrag(null);
    };
    const move = (e: globalThis.PointerEvent) => {
      if (!source.current && dockDragging) source.current = { id: dockDragging, x: e.clientX, y: e.clientY, started: true };
      const s = source.current;
      if (!s) return;
      if (!s.started && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 4) return;
      if (!s.started) s.tab?.setPointerCapture?.(s.pointer!);
      s.started = true;
      setDrag({ id: s.id, x: e.clientX, y: e.clientY, target: targetAt(s.id, e.clientX, e.clientY, !!s.tab) });
    };
    const up = (e: globalThis.PointerEvent) => {
      const s = source.current;
      if (s?.started) {
        const target = targetAt(s.id, e.clientX, e.clientY, !!s.tab);
        if (target) dropOn(s.id, target);
        draggedLately = true;
        setTimeout(() => (draggedLately = false));
      }
      end();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && end();
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", end);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", key);
    };
  }, [host, list]);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    source.current = { id: e.currentTarget.dataset.id!, x: e.clientX, y: e.clientY, started: false, tab: e.currentTarget, pointer: e.pointerId };
  };
  return { drag, onPointerDown };
}

/** What a tab drag shows: the dragged tab following the pointer, and the pane it would land in highlighted. */
function DragFeedback({ drag }: { drag: Drag }) {
  const panel = dock?.getPanel(drag.id);
  const t = drag.target;
  const box = t?.kind === "group" ? t.group.element.getBoundingClientRect() : null;
  const top = box && t?.kind === "group" && t.zone === "bottom" ? box.bottom - box.height * 0.35 : box?.top;
  return createPortal(
    <>
      {box && <div className="strip-drop-target pointer-events-none fixed z-50" style={{ left: box.left, top, width: box.width, height: box.bottom - top! }} />}
      {panel && t?.kind !== "strip" && (
        <div className="strip-drag-ghost pointer-events-none fixed z-50 flex h-7 max-w-52 items-center gap-1.5 px-2.5 text-[12px]" style={{ left: drag.x + 12, top: drag.y + 8 }}>
          <TabLabel panel={panel} />
        </div>
      )}
    </>,
    document.body,
  );
}

/** The title-bar tab strip: every center-column tab, pane by pane, scrolling sideways, then the + menu; a tab dropped anywhere on it moves there, and its empty room drags the window. */
export function Strip() {
  const tabs = useSyncExternalStore(onStrip, () => strip);
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const { drag, onPointerDown } = useStripDrag(host, ref);
  const marker = drag?.target?.kind === "strip" ? drag.target.marker : null;
  const active = tabs.find((t) => t.state === "active")?.id;
  useEffect(() => {
    ref.current?.querySelector('[data-state="active"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div ref={host} data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-0.5 self-stretch pr-6">
      <div ref={ref} role="tablist" aria-label="Tabs" data-tauri-drag-region className="relative flex min-w-0 items-stretch self-stretch overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t) => (
          <StripTab key={t.id} {...t} onPointerDown={onPointerDown} />
        ))}
        {marker !== null && <div className="pointer-events-none absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-primary" style={{ left: marker }} />}
      </div>
      <AddMenu />
      {drag && <DragFeedback drag={drag} />}
    </div>
  );
}

/** The + of a right-column group's header. */
function GroupAdd({ group }: IDockviewHeaderActionsProps) {
  useSyncExternalStore(onStrip, () => strip);
  return right.has(group.id) ? <AddMenu group={group} /> : null;
}

function Watermark() {
  return (
    <FirstRun>
      <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
        <p>Pick a task or session on the left to open it here.</p>
        <p className="text-[12px]">Artifacts and changes open from the panels on the right; ⌘K does everything else.</p>
      </div>
    </FirstRun>
  );
}

function guarded(title: string, Body: FunctionComponent<IDockviewPanelProps<Params>>) {
  return (props: IDockviewPanelProps<Params>) => (
    <ErrorBoundary title={`${title} failed`}>
      <Body {...props} />
    </ErrorBoundary>
  );
}

const viewTitles: Record<View["kind"], string> = { session: "Session", new: "New session", artifact: "Artifact", terminal: "Terminal", diff: "Changes" };

/** What a task's tab shows for view; a closed terminal gives way to the task's chat. */
function ViewBody({ api, task, view }: { api: IDockviewPanelProps["api"]; task: Addr; view: View }) {
  switch (view.kind) {
    case "session":
      return <SessionTab session={view.addr} task={task} />;
    case "new":
      return <SessionTab session={null} task={task} />;
    case "artifact":
      return <ArtifactTab addr={view.addr} task={task} />;
    case "terminal":
      return <TerminalView addr={view.addr} onClosed={() => void chatView(task).then((v) => api.updateParameters({ task, view: v }))} />;
    case "diff":
      return <Changes addr={task} file={view.file} at={view.at} />;
  }
}

/** A task's tab: shows view, and keeps its last chat and document mounted out of sight, so they come back where they were left. */
function TaskPanel({ api, params: { task, view = { kind: "new" } } }: IDockviewPanelProps<Params>) {
  const [kept, setKept] = useState<View[]>([]);
  const views = keptViews(kept, view);
  if (JSON.stringify(views) !== JSON.stringify(kept)) setKept(views);
  return (
    <div className="relative h-full">
      {views.map((v) => {
        const shown = v === view;
        return (
          <div key={viewKey(v)} inert={!shown} className={cn("absolute inset-0", !shown && "invisible")}>
            <ErrorBoundary title={`${viewTitles[v.kind]} failed`}>
              <ViewBody api={api} task={task} view={v} />
            </ErrorBoundary>
          </div>
        );
      })}
    </div>
  );
}

/** The bar above a tab that shows no session, with the button back to the one it came from; a tool panel has it only in the center column. */
function BackBar({ api, params }: IDockviewPanelProps<Params>) {
  const focus = useFocus();
  const { tree, loose } = useTree();
  const center = useSyncExternalStore(onStrip, () => isCenter(api.group));
  useSyncExternalStore(onStrip, () => lastContent);
  const tool = !kindOf(api.id);
  if (tool ? !center : params.view?.kind === "session") return null;
  const target = returnTo(walk([...tree, ...loose]), tool ? taskOf(focus) : params.task, tool ? origin() : params.from);
  if (!target) return null;
  const { task, session } = target;
  const back = () => {
    openSession(session.addr, task);
    focusComposer(task);
  };
  return (
    <div className="flex h-8 shrink-0 items-center border-b px-1.5">
      <Button variant="ghost" size="xs" className="min-w-0 shrink" title="Back to the session" onClick={back}>
        <ArrowLeft />
        <span className="truncate">Back to {session.title}</span>
      </Button>
    </div>
  );
}

function withBack(Body: FunctionComponent<IDockviewPanelProps<Params>>) {
  return (props: IDockviewPanelProps<Params>) => (
    <div className="flex h-full flex-col">
      <BackBar {...props} />
      <div className="min-h-0 flex-1">
        <Body {...props} />
      </div>
    </div>
  );
}

const components = {
  panel: withBack(PanelHost),
  task: withBack(TaskPanel),
  draft: withBack(guarded("New task", ({ params }) => <DraftTask key={params.task} project={params.task} />)),
  terminal: withBack(guarded("Terminal", ({ api }) => <TerminalView key={api.id} addr={api.id} onClosed={() => api.close()} />)),
};

const tabComponents = { node: HeaderTab };

/** The workspace: the center column of content tabs and the right column of panels, restored from ui:layout, or the Default preset, saved there as they change. */
export function Dock() {
  const c = useClient();
  useEffect(() => {
    window.addEventListener("keydown", onEnter);
    return () => window.removeEventListener("keydown", onEnter);
  }, []);
  return (
    <DockviewReact
      theme={{ ...themeAbyssSpaced, name: "layer8", gap: 6 }}
      components={components}
      tabComponents={tabComponents}
      defaultTabComponent={HeaderTab}
      watermarkComponent={Watermark}
      defaultRenderer="always"
      dndStrategy="pointer"
      rightHeaderActionsComponent={GroupAdd}
      dropOverlayModel={({ location }) => (location === "content" ? { activationSize: { type: "percentage", value: 35 } } : undefined)}
      onReady={async ({ api }) => {
        dock = api;
        client = c;
        api.onDidActiveGroupChange((g) => {
          if (g?.api.location.type === "grid") lastActive[areaOfGroup(g)] = g.id;
        });
        api.onDidLayoutChange(() => regroup(api));
        api.onWillDragPanel((e) => (dockDragging = e.panel.id));
        api.onWillShowOverlay((e) => {
          const id = e.getData()?.panelId ?? getPanelData()?.panelId;
          if (!id || !e.group) return;
          if (e.group.api.location.type !== "grid" && areasOf(id)) return e.preventDefault();
          const area = dropArea(areaOfGroup(e.group), e.kind, e.position);
          if (area && !allowed(id, area)) e.preventDefault();
        });
        onChrome(() => syncRight(api));
        const refresh = () => refreshStrip(api);
        [api.onDidAddPanel, api.onDidRemovePanel, api.onDidMovePanel, api.onDidActivePanelChange, api.onDidAddGroup, api.onDidRemoveGroup, api.onDidLayoutChange].forEach(
          (on) => on(refresh),
        );
        api.onDidActivePanelChange(({ panel }) => {
          const addr = panel && focusOf(panel.id, panel.params);
          if (addr) setFocus(addr, panel.params?.task);
          const view = (panel?.params as Params | undefined)?.view;
          if (view?.kind === "session") rememberSession(panel!.params!.task, view.addr);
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
