import { FileText, FolderTree, GitCompare, GitPullRequest, PanelRightClose, type LucideIcon } from "lucide-react";
import type { FunctionComponent, PointerEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArtifactList } from "@/panels/artifacts";
import { ChangesList } from "@/panels/changes";
import { FilesPanel } from "@/panels/files";
import { PRPanel } from "@/panels/pr";
import { TasksPanel } from "@/panels/tasks/panel";
import { setChrome, useChrome } from "./chrome";

/** A side area of the window whose inner edge drags to resize it. */
function Pane({ side, width, onWidth, children }: { side: "left" | "right"; width: number; onWidth: (w: number) => void; children: ReactNode }) {
  function drag(e: PointerEvent<HTMLDivElement>) {
    const [x0, w0] = [e.clientX, width];
    const move = (m: globalThis.PointerEvent) => onWidth(Math.min(640, Math.max(180, w0 + (side === "left" ? m.clientX - x0 : x0 - m.clientX))));
    const up = () => removeEventListener("pointermove", move);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up, { once: true });
  }
  return (
    <aside style={{ width }} className={cn("relative flex shrink-0 flex-col bg-card", side === "left" ? "border-r" : "border-l")}>
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        onPointerDown={drag}
        className={cn("absolute inset-y-0 z-10 w-1.5 cursor-col-resize hover:bg-primary/30", side === "left" ? "-right-1" : "-left-1")}
      />
    </aside>
  );
}

/** The left area: projects, tasks and the focused task's sessions. */
export function Sidebar() {
  const c = useChrome();
  if (!c.sidebar) return null;
  return (
    <Pane side="left" width={c.sidebarWidth} onWidth={(sidebarWidth) => setChrome({ sidebarWidth })}>
      <TasksPanel />
    </Pane>
  );
}

const tabs: { id: string; title: string; icon: LucideIcon; component: FunctionComponent }[] = [
  { id: "artifacts", title: "Artifacts", icon: FileText, component: ArtifactList },
  { id: "changes", title: "Changes", icon: GitCompare, component: ChangesList },
  { id: "pr", title: "PR", icon: GitPullRequest, component: PRPanel },
  { id: "files", title: "Files", icon: FolderTree, component: FilesPanel },
];

/** The right area: the focused task's artifacts, changes, pull request and files, one tab at a time. */
export function Inspector() {
  const c = useChrome();
  if (!c.inspector) return null;
  const current = tabs.find((t) => t.id === c.inspectorTab) ?? tabs[0];
  return (
    <Pane side="right" width={c.inspectorWidth} onWidth={(inspectorWidth) => setChrome({ inspectorWidth })}>
      <div role="tablist" aria-label="Inspector" className="flex h-9 shrink-0 items-center gap-0.5 border-b px-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t === current}
            onClick={() => setChrome({ inspectorTab: t.id })}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground",
              t === current && "bg-muted text-foreground",
            )}
          >
            <t.icon className="size-3.5" />
            {t.title}
          </button>
        ))}
        <Button variant="ghost" size="icon-xs" className="ml-auto" title="Hide the inspector" onClick={() => setChrome({ inspector: false })}>
          <PanelRightClose />
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        <current.component />
      </div>
    </Pane>
  );
}
