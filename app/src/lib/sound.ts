import { useEffect, useRef } from "react";
import type { UiSettings } from "@/lib/keymap";
import { useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { walk, type TreeItem } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";

export interface Sound {
  on: boolean;
  name: SoundName;
}

/** Each sound as the notes it plays: frequency in Hz, start and length in seconds. */
const notes = {
  chime: [
    [880, 0, 0.35],
    [1320, 0.12, 0.5],
  ],
  ding: [[1568, 0, 0.6]],
  pop: [[660, 0, 0.08]],
  bell: [
    [523, 0, 0.9],
    [1046, 0, 0.6],
    [1568, 0, 0.4],
  ],
} as const;

export type SoundName = keyof typeof notes;
export const soundNames = Object.keys(notes) as SoundName[];

let audio: AudioContext | undefined;

/** Plays a sound once. */
export function play(name: SoundName) {
  audio ??= new AudioContext();
  const t = audio.currentTime;
  for (const [freq, start, length] of notes[name]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + start);
    gain.gain.exponentialRampToValueAtTime(0.2, t + start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + start + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(t + start);
    osc.stop(t + start + length);
  }
}

const busy = new Set(["starting", "running"]);
const ready = new Set(["idle", "waiting"]);

/** The sessions that went from working to waiting on the user between two reads of their status. */
export function endedTurns(before: Map<Addr, string>, after: Map<Addr, string>): Addr[] {
  return [...after].filter(([addr, status]) => ready.has(status) && busy.has(before.get(addr) ?? "")).map(([addr]) => addr);
}

/** The status of every session in the tree, by address. */
export function sessionStatuses(tree: TreeItem[]): Map<Addr, string> {
  return new Map(walk(tree).flatMap((i) => i.sessions.map((s) => [s.addr, s.status ?? ""] as const)));
}

/** The sound settings saved in ui:settings. */
export function useSound(): Sound {
  return (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.sound ?? { on: true, name: "chime" };
}

/** Plays the chosen sound whenever a session finishes its turn and waits for the user. */
export function useTurnSound() {
  const { tree } = useTree();
  const sound = useSound();
  const last = useRef(new Map<Addr, string>());
  useEffect(() => {
    const now = sessionStatuses(tree);
    if (sound.on && endedTurns(last.current, now).length > 0) play(sound.name);
    last.current = now;
  }, [tree, sound.on, sound.name]);
}
