/** A node of dockview's serialized grid: a group, or a row/column of nodes. */
export type GridNode = { type: "leaf"; data: { id: string } } | { type: "branch"; data: GridNode[] };

/** The area of the window a group sits in. */
export type Area = "center" | "right";

function leaves(node: GridNode): string[] {
  return node.type === "leaf" ? [node.data.id] : node.data.flatMap(leaves);
}

/**
 * Returns the groups of the right column given the groups known to be in it: in a row, every group from the first
 * child holding a known right group to the far edge; in a column, the right groups of each child.
 */
export function rightColumn(node: GridNode, horizontal: boolean, marked: Set<string>): string[] {
  if (node.type === "leaf") return marked.has(node.data.id) ? [node.data.id] : [];
  if (!horizontal) return node.data.flatMap((c) => rightColumn(c, true, marked));
  const first = node.data.findIndex((c) => leaves(c).some((id) => marked.has(id)));
  return first < 0 ? [] : node.data.slice(first).flatMap(leaves);
}

/** Returns the area a panel opens in by default for a registered slot. */
export function areaOf(slot: string | undefined): Area {
  return slot === "right" || slot === "right-bottom" ? "right" : "center";
}

/** Returns the area a panel allowed in areas opens in when wanted: wanted when allowed, else the first allowed area. */
export function placeIn(areas: Area[] | undefined, wanted: Area): Area {
  return !areas || areas.includes(wanted) ? wanted : areas[0];
}

/** Returns the area a drop over a group in groupArea puts the tab in, or null when the grid decides it after the drop. */
export function dropArea(groupArea: Area, kind: "tab" | "header_space" | "content" | "edge", position: "top" | "bottom" | "left" | "right" | "center"): Area | null {
  if (kind === "edge") return null;
  if (kind === "content" && (position === "left" || position === "right")) return null;
  return groupArea;
}
