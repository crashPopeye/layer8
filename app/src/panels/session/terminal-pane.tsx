import { ChevronDown, Plus } from "lucide-react";
import type { PointerEvent } from "react";
import { TerminalView } from "@/components/terminal";
import { Button } from "@/components/ui/button";
import { toast } from "@/shell/Toasts";
import { useClient, useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { hideTerminal, setPaneHeight, showTerminal, usePane, usePaneHeight } from "./terminal-store";

/** The task's terminal pane under its chat: a drag handle, then the shown terminal with the task's terminals as chips; nothing when hidden. */
export function TerminalPane({ task }: { task: Addr }) {
  const client = useClient();
  const shown = usePane(task);
  const height = usePaneHeight();
  const terminals = (useNode(task, 1).node?.children ?? []).filter((c) => c.kind === "terminal");
  if (!shown) return null;

  function drag(e: PointerEvent<HTMLDivElement>) {
    const [y0, h0] = [e.clientY, height];
    const move = (m: globalThis.PointerEvent) => setPaneHeight(h0 + y0 - m.clientY);
    const up = () => removeEventListener("pointermove", move);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up, { once: true });
  }
  async function open() {
    const [r] = await client.doOps([{ target: task, action: "open-terminal" }]);
    if (!r.ok) toast("error", r.message ?? "Could not open a terminal");
  }
  function closed() {
    const next = terminals.find((t) => t.addr !== shown);
    if (next) showTerminal(task, next.addr);
    else hideTerminal(task);
  }

  const actions = (
    <>
      {terminals.map((t, i) => (
        <button
          key={t.addr}
          type="button"
          aria-pressed={t.addr === shown}
          onClick={() => showTerminal(task, t.addr)}
          className={cn("shrink-0 rounded px-1.5 py-0.5 hover:bg-accent", t.addr === shown && "bg-accent text-foreground")}
        >
          {t.title} {i + 1}
        </button>
      ))}
      <Button variant="ghost" size="icon-xs" title="New terminal" onClick={open}>
        <Plus />
      </Button>
      <Button variant="ghost" size="icon-xs" title="Hide terminal" onClick={() => hideTerminal(task)}>
        <ChevronDown />
      </Button>
    </>
  );
  return (
    <div style={{ height }} className="relative flex shrink-0 flex-col border-t">
      <div
        role="separator"
        aria-orientation="horizontal"
        onPointerDown={drag}
        className="absolute inset-x-0 -top-1 z-10 h-1.5 cursor-row-resize hover:bg-primary/30"
      />
      <TerminalView key={shown} addr={shown} onClosed={closed} actions={actions} />
    </div>
  );
}
