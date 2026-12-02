import { ExternalLink, PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openPanel } from "@/dock/Dock";
import type { UiSettings } from "@/lib/keymap";
import { useNode } from "@/lib/react";
import { shortcutsFor, type Resolved } from "@/lib/shortcuts";
import { openUrl } from "@/lib/tauri";
import type { Addr } from "@/lib/types";

/** The shortcuts of the node at addr; a task without a link borrows the link of the task in fallback. */
export function useShortcuts(addr: Addr, fallback?: Addr): Resolved[] {
  const rules = (useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.shortcuts ?? [];
  const node = useNode(addr, 0).node;
  const borrowed = useNode(fallback ?? addr, 0).node?.fields?.link;
  if (!node) return [];
  return shortcutsFor({ kind: node.kind, fields: { ...node.fields, link: node.fields?.link ?? borrowed } }, rules);
}

/** Opens a shortcut's panel, after going to its node, or else its URL. */
function open(s: Resolved, go?: () => void) {
  if (s.panel) {
    go?.();
    openPanel(s.panel);
  } else if (s.url) openUrl(s.url);
}

/** A node's shortcuts as labelled pills. */
export function ShortcutPills({ addr, fallback }: { addr: Addr; fallback?: Addr }) {
  return useShortcuts(addr, fallback).map((s) => (
    <button
      key={s.label}
      className="max-w-48 shrink-0 truncate rounded-full border px-2 py-0.5 font-mono text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
      title={s.panel ? `Open the ${s.panel} panel` : `Open ${s.url}`}
      onClick={() => open(s)}
    >
      {s.label}
    </button>
  ));
}

/** A node's shortcuts as small icon buttons; go shows the node before a panel opens for it. */
export function ShortcutIcons({ addr, go }: { addr: Addr; go: () => void }) {
  return useShortcuts(addr).map((s) => (
    <Button
      key={s.label}
      variant="ghost"
      size="icon-xs"
      title={s.label}
      onClick={(e) => {
        e.stopPropagation();
        open(s, go);
      }}
    >
      {s.panel ? <PanelRight /> : <ExternalLink />}
    </Button>
  ));
}
