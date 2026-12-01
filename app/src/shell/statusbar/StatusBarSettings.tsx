import { ArrowDown, ArrowLeftRight, ArrowUp, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { toast } from "../Toasts";
import { flip, hide, layoutOf, move, show, type StatusBarLayout } from "./layout";
import { useSegments, type Segment } from "./registry";

/** The status bar's segments on each side and the hidden ones, with buttons to reorder, move, show and hide them. */
export function StatusBarSettings() {
  const client = useClient();
  const segments = useSegments();
  const layout = layoutOf((useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.statusBar);
  const known = new Set(segments.keys());
  const save = (args: Partial<StatusBarLayout>) =>
    client
      .doOps([{ target: "ui:settings", action: "set-status-bar", args }])
      .then(([r]) => !r.ok && toast("error", r.message ?? "set-status-bar failed"));

  const label = (s: Segment) => (s.plugin ? `${s.title} (plugin)` : s.title);
  const shown = (ids: string[]) => ids.flatMap((id) => segments.get(id) ?? []);
  const hidden = [...segments.values()].filter((s) => !layout.left.includes(s.id) && !layout.right.includes(s.id));

  const row = (s: Segment, visible: boolean) => (
    <div key={s.id} className="flex items-center gap-1">
      <span className="flex-1 truncate">{label(s)}</span>
      {visible && (
        <>
          <Button size="icon-xs" variant="ghost" title="Move up" onClick={() => save(move(layout, s.id, -1, known))}>
            <ArrowUp />
          </Button>
          <Button size="icon-xs" variant="ghost" title="Move down" onClick={() => save(move(layout, s.id, 1, known))}>
            <ArrowDown />
          </Button>
          <Button size="icon-xs" variant="ghost" title="Move to the other side" onClick={() => save(flip(layout, s.id))}>
            <ArrowLeftRight />
          </Button>
        </>
      )}
      <Button
        size="icon-xs"
        variant="ghost"
        title={visible ? `Hide ${s.title}` : `Show ${s.title}`}
        onClick={() => save(visible ? hide(layout, s.id) : show(layout, s.id))}
      >
        {visible ? <Eye /> : <EyeOff />}
      </Button>
    </div>
  );

  const list = (title: string, items: Segment[], visible: boolean) => (
    <section className="grid content-start gap-1">
      <h3 className="text-[11px] text-muted-foreground">{title}</h3>
      {items.length ? items.map((s) => row(s, visible)) : <p className="text-muted-foreground">None</p>}
    </section>
  );

  return (
    <div className="grid content-start gap-4 text-[12px]">
      <p className="text-muted-foreground">Choose what the status bar at the bottom of the window shows, and in what order.</p>
      {list("Left", shown(layout.left), true)}
      {list("Right", shown(layout.right), true)}
      {list("Hidden", hidden, false)}
      <div>
        <Button size="xs" variant="outline" onClick={() => save({})}>
          Reset to default
        </Button>
      </div>
    </div>
  );
}
