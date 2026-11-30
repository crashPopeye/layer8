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
