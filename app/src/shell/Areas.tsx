import type { PointerEvent, ReactNode } from "react";
import { TasksPanel } from "@/panels/tasks/panel";
import { setChrome, useChrome } from "./chrome";

/** The left area of the window, whose right edge drags to resize it. */
function Pane({ width, onWidth, children }: { width: number; onWidth: (w: number) => void; children: ReactNode }) {
  function drag(e: PointerEvent<HTMLDivElement>) {
    const [x0, w0] = [e.clientX, width];
    const move = (m: globalThis.PointerEvent) => onWidth(Math.min(640, Math.max(180, w0 + m.clientX - x0)));
    const up = () => removeEventListener("pointermove", move);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up, { once: true });
  }
  return (
    <aside style={{ width }} className="relative flex shrink-0 flex-col border-r bg-card">
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        onPointerDown={drag}
        className="absolute inset-y-0 -right-1 z-10 w-1.5 cursor-col-resize hover:bg-primary/30"
      />
    </aside>
  );
}

/** The left area: projects, tasks and the focused task's sessions. */
export function Sidebar() {
  const c = useChrome();
  if (!c.sidebar) return null;
  return (
    <Pane width={c.sidebarWidth} onWidth={(sidebarWidth) => setChrome({ sidebarWidth })}>
      <TasksPanel />
    </Pane>
  );
}
