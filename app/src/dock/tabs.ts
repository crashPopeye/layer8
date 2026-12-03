/** A closed tab: what it takes to add it back as it was. */
export interface ClosedTab {
  id: string;
  component: string;
  tabComponent?: string;
  title?: string;
  params?: object;
}

/** A stack of closed tabs holding the newest limit, a tab closed again replacing its older entry. */
export function closedStack(limit = 20) {
  let tabs: ClosedTab[] = [];
  return {
    push(tab: ClosedTab) {
      tabs = [...tabs.filter((t) => t.id !== tab.id), tab].slice(-limit);
    },
    pop: (): ClosedTab | undefined => tabs.pop(),
  };
}

/** The tabs "Close others" closes: every tab but id. */
export const othersOf = (ids: string[], id: string) => ids.filter((i) => i !== id);

/** The tabs "Close to the right" closes: those after id, none when id is not there. */
export function rightOf(ids: string[], id: string) {
  const at = ids.indexOf(id);
  return at < 0 ? [] : ids.slice(at + 1);
}

/** A workspace pane as the title-bar strip sees it: its tabs in order and the one it shows. */
export interface StripGroup {
  id: string;
  panels: string[];
  shown?: string;
}

/** How a strip tab reads: the focused tab, a tab another pane shows, or one behind another tab. */
export type TabState = "active" | "visible" | "hidden";

/** Returns every tab of the panes, pane by pane in tab order, with its state given the focused tab. */
export function stripOf(groups: StripGroup[], active?: string) {
  return groups.flatMap((g) =>
    g.panels.map((id) => ({ id, group: g.id, state: (id === active ? "active" : id === g.shown ? "visible" : "hidden") as TabState })),
  );
}

/** Returns where a tab dropped on over (after it when after) goes: over's pane and the index to move it to there. */
export function dropAt(groups: StripGroup[], dragged: string, over: string, after: boolean) {
  const g = groups.find((g) => g.panels.includes(over))!;
  const rest = g.panels.filter((id) => id !== dragged);
  return { group: g.id, index: rest.indexOf(over) + (after ? 1 : 0) };
}

/** Returns where a tab dropped on the strip goes: as dropAt when over a tab, else at the end of the last pane. */
export function stripDrop(groups: StripGroup[], dragged: string, over: string | null, after: boolean) {
  if (over) return dropAt(groups, dragged, over, after);
  const last = groups[groups.length - 1];
  return { group: last.id, index: last.panels.filter((id) => id !== dragged).length };
}
