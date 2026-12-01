import { TriangleAlert } from "lucide-react";
import { ErrorBoundary } from "@/components/error-card";
import type { UiSettings } from "@/lib/keymap";
import { useNode } from "@/lib/react";
import { cn } from "@/lib/utils";
import { layoutOf } from "./statusbar/layout";
import { useSegments } from "./statusbar/registry";
import "./statusbar/segments";

function Side({ ids, className }: { ids: string[]; className?: string }) {
  const segments = useSegments();
  return (
    <div className={cn("flex min-w-0 items-center gap-3.5 overflow-hidden", className)}>
      {ids.map((id) => {
        const s = segments.get(id);
        if (!s) return null;
        return (
          <ErrorBoundary
            key={id}
            title={s.title}
            fallback={(e) => (
              <span className="shrink-0 text-bad" title={`${s.title}: ${e.message}`}>
                <TriangleAlert className="size-3" />
              </span>
            )}
          >
            <s.component />
          </ErrorBoundary>
        );
      })}
    </div>
  );
}

/** The window's status bar: the segments ui:settings lists on each side, the default ones when it lists none. */
export function Footer() {
  const { left, right } = layoutOf((useNode("ui:settings", 0).node?.fields as UiSettings | undefined)?.statusBar);
  return (
    <footer className="flex h-[26px] shrink-0 items-center gap-3.5 border-t px-3 text-[11px] text-muted-foreground">
      <Side ids={left} className="flex-1" />
      <Side ids={right} />
    </footer>
  );
}
