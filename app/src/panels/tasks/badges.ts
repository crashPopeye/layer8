import type { FunctionComponent } from "react";
import { createRegistry } from "@/lib/registry";
import type { Addr } from "@/lib/types";

/** Something a task or session row of the sidebar shows on its right; its component renders null when it has nothing to show. */
export interface Badge {
  /** Built-in ids like `pr`; plugin badges are `<plugin>:<id>`. */
  id: string;
  title: string;
  on: "task" | "session";
  component: FunctionComponent<{ addr: Addr }>;
  /** The plugin that registered the badge; built-in badges have none. */
  plugin?: string;
}

const badges = createRegistry<Badge>();

/** Adds a badge, replacing any badge with the same id, and returns the function that removes it. */
export const registerBadge = badges.register;

/** Returns the badges shown on rows of kind on, in registration order. */
export function useBadges(on: Badge["on"]): Badge[] {
  return [...badges.use().values()].filter((b) => b.on === on);
}
