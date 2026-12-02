import type { FunctionComponent } from "react";
import { createRegistry } from "@/lib/registry";

/** A piece of the status bar; its component renders null when it has nothing to show. */
export interface Segment {
  /** Built-in ids like `branch`; plugin segments are `<plugin>:<id>`. */
  id: string;
  title: string;
  component: FunctionComponent;
  /** The plugin that registered the segment; built-in segments have none. */
  plugin?: string;
}

const segments = createRegistry<Segment>();

/** Adds a segment, replacing any segment with the same id, and returns the function that removes it. */
export const registerSegment = segments.register;

/** Returns every registered segment by id and re-renders when one is added or removed. */
export const useSegments = segments.use;
