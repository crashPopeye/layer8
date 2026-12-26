import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { play, soundNames, useSound, type SoundName } from "@/lib/sound";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { taskOf, useFocus } from "@/lib/focus";
import { combo, hasModifier, shortcuts, useKeys, type UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { cn } from "@/lib/utils";
import { capabilities } from "@/panels/session/composer";
import { SettingsPicker, type Model, type Settings } from "@/panels/session/settings";
import { walk } from "@/panels/tasks/tree";
import { useTree } from "@/panels/tasks/use-tree";
import { ThemePanel } from "@/panels/theme";
import { Connections } from "./Connections";
import { ShortcutRules } from "./ShortcutRules";
import { StageList } from "./StageList";
import { PluginSources } from "./PluginSources";
import { StatusBarSettings } from "./statusbar/StatusBarSettings";
import { toast } from "./Toasts";

const sections = ["Appearance", "Defaults", "Keyboard shortcuts", "Task shortcuts", "Task statuses", "Sound", "Status bar", "Plugins", "Connections"] as const;

/** A section of the settings dialog. */
export type SettingsSection = (typeof sections)[number];

let state: { open: boolean; section: SettingsSection } = { open: false, section: "Appearance" };
const subscribers = new Set<() => void>();

/** Opens or closes the settings dialog, on section when one is given. */
export function setSettingsOpen(next: boolean, section: SettingsSection = state.section) {
  state = { open: next, section };
  subscribers.forEach((s) => s());
}

function useRun() {
  const client = useClient();
  return (action: string, args: unknown) =>
    client.doOps([{ target: "ui:settings", action, args }]).then(([r]) => !r.ok && toast("error", r.message ?? `${action} failed`));
}

/** The harness, model, effort and permission mode new sessions start with, offered by the focused or first task. */
function Defaults() {
  const client = useClient();
  const run = useRun();
  const focused = taskOf(useFocus());
  const { tree } = useTree();
  const task = focused ?? walk(tree).find((i) => i.kind === "task")?.addr ?? null;
  const taskNode = useNode(task ?? "app", 0).node;
  const saved = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.defaults;
  const settings: Settings = { harness: "claude", model: "", effort: "", permissionMode: "", ...saved };
  const [models, setModels] = useState<Model[]>([]);
  useEffect(() => {
    if (!task) return;
    let alive = true;
    capabilities(client, task, settings.harness).then((c) => alive && setModels(c.models ?? []), () => alive && setModels([]));
    return () => {
      alive = false;
    };
  }, [client, task, settings.harness]);
  const harnesses = ((taskNode?.actions.find((a) => a.name === "start-session")?.args as any)?.properties?.harness?.enum ?? ["claude"]) as string[];
  return (
    <div className="grid content-start gap-3">
      <p className="text-[12px] text-muted-foreground">New sessions start with these; a session can still change them in its composer.</p>
      <SettingsPicker settings={settings} models={models} harnesses={harnesses} onChange={(patch) => run("set-defaults", patch)} />
    </div>
  );
}

/** The sound played when a session finishes its turn: on or off, which one, and a button to hear it. */
function SoundSettings() {
  const run = useRun();
  const sound = useSound();
  return (
    <div className="grid content-start gap-3 text-[12px]">
      <p className="text-muted-foreground">Plays when a session finishes its turn or asks for approval.</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={sound.on} onChange={(e) => run("set-sound", { on: e.target.checked })} />
        Play a sound
      </label>
      <div className="flex items-center gap-2">
        <Select
          aria-label="Sound"
          className="w-40"
          value={sound.name}
          options={soundNames}
          onValueChange={(name) => {
            play(name as SoundName);
            run("set-sound", { name });
          }}
        />
        <Button size="xs" variant="ghost" onClick={() => play(sound.name)}>
          Preview
        </Button>
      </div>
    </div>
  );
}

/** The vim-style keys: on or off, and what they do. */
function VimKeys() {
  const run = useRun();
  const on = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.vimKeys ?? true;
  return (
    <div className="mb-2 grid gap-1">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => run("set-vim-keys", { on: e.target.checked })} />
        Vim-style keys
      </label>
      <p className="text-muted-foreground">
        Outside a text field: j/k scroll or move down and up, h/l go to the pane on the left and right, H/L show the previous and next tab, gg/G go to the top and bottom, ⌃d/⌃u scroll half a page, ⏎ opens a row. ⌃[ is Esc everywhere, except in a terminal.
      </p>
    </div>
  );
}

/** Vim mode in the message box: on or off, and how to leave it. */
function VimEditor() {
  const run = useRun();
  const on = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.vimEditor ?? false;
  return (
    <div className="mb-2 grid gap-1">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => run("set-vim-editor", { on: e.target.checked })} />
        Vim mode in the message box
      </label>
      <p className="text-muted-foreground">Esc or ⌃[ goes to normal mode; again leaves the box.</p>
    </div>
  );
}

/** The keyboard labels: on or off, and how to use them. */
function LabelMode() {
  const run = useRun();
  const keys = useKeys();
  const on = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.labelMode ?? false;
  return (
    <div className="mb-2 grid gap-1">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => run("set-label-mode", { on: e.target.checked })} />
        Labels
      </label>
      <p className="text-muted-foreground">
        Press things from the keyboard: {keys.labels} anywhere, or f outside a text field, then type the label. Copy from the chat: y outside a
        text field, or {keys.labels} and then y. Esc closes the labels.
      </p>
    </div>
  );
}

/** Every window shortcut with its key: click a key to record a new one, reset to go back to the built-in one. */
function Shortcuts() {
  const run = useRun();
  const keys = useKeys();
  const [recording, setRecording] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const record = (id: string) => (e: KeyboardEvent) => {
    if (recording !== id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return setRecording(null);
    const key = combo(e.nativeEvent);
    if (!key) return;
    if (!hasModifier(key)) return setHint("Add ⌘, ⌃ or ⌥ so the key does not clash with typing.");
    setRecording(null);
    setHint(null);
    run("bind", { command: id, key });
  };

  return (
    <div className="grid content-start gap-1 text-[12px]">
      <VimKeys />
      <VimEditor />
      <LabelMode />
      {shortcuts.map((s) => {
        const clash = shortcuts.find((o) => o.id !== s.id && keys[o.id] === keys[s.id]);
        return (
          <div key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto_56px] items-center gap-2">
            <span className="truncate">
              {s.title}
              {clash && <span className="text-bad"> · same key as {clash.title}</span>}
            </span>
            <button
              type="button"
              className={cn("min-w-20 rounded border border-b-2 px-2 py-0.5 font-mono", recording === s.id && "border-primary text-primary")}
              onClick={(e) => {
                e.currentTarget.focus(); // WebKit does not focus a button on click, and the key goes to the focus.
                setRecording(recording === s.id ? null : s.id);
              }}
              data-records-keys={recording === s.id || undefined}
              onKeyDown={record(s.id)}
              onBlur={() => recording === s.id && setRecording(null)}
            >
              {recording === s.id ? "press a key…" : keys[s.id]}
            </button>
            {keys[s.id] !== s.key ? (
              <Button size="xs" variant="ghost" onClick={() => run("bind", { command: s.id, key: "" })}>
                reset
              </Button>
            ) : (
              <span />
            )}
          </div>
        );
      })}
      {hint && <p className="text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** The settings dialog: appearance, defaults for new sessions, keyboard shortcuts, task shortcuts, task statuses, the sound, the status bar, plugin sources and connections. */
export function SettingsDialog() {
  const { open, section } = useSyncExternalStore(
    (s) => {
      subscribers.add(s);
      return () => subscribers.delete(s);
    },
    () => state,
  );
  const setSection = (s: SettingsSection) => setSettingsOpen(true, s);
  return (
    <Dialog open={open} onOpenChange={(next) => setSettingsOpen(next)}>
      <DialogContent className="h-[70vh] max-w-3xl grid-cols-[150px_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] p-0">
        <DialogTitle className="col-span-2 border-b px-5 py-3 text-[14px] font-medium">Settings</DialogTitle>
        <DialogDescription className="sr-only">Appearance, defaults for new sessions, keyboard shortcuts, task shortcuts, task statuses, the sound, the status bar, plugin sources and connections.</DialogDescription>
        <nav className="grid content-start gap-0.5 border-r p-2 text-[12px]">
          {sections.map((s) => (
            <button
              key={s}
              type="button"
              className={cn("rounded-md px-2 py-1.5 text-left text-muted-foreground hover:bg-muted", s === section && "bg-muted text-foreground")}
              onClick={() => setSection(s)}
            >
              {s}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-auto p-4">
          {section === "Appearance" && <ThemePanel />}
          {section === "Defaults" && <Defaults />}
          {section === "Keyboard shortcuts" && <Shortcuts />}
          {section === "Task shortcuts" && <ShortcutRules />}
          {section === "Task statuses" && <StageList />}
          {section === "Sound" && <SoundSettings />}
          {section === "Status bar" && <StatusBarSettings />}
          {section === "Plugins" && <PluginSources />}
          {section === "Connections" && <Connections />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
