import type { ComponentProps } from "react"
import { LoaderCircle } from "lucide-react"
import { cn } from "@/lib/utils"

/** A small spinning circle that says work is in progress. */
function Spinner({ className }: { className?: string }) {
  return <LoaderCircle role="status" aria-label="Working" className={cn("size-3 shrink-0 animate-spin text-muted-foreground", className)} />
}

/** A spinner with a short label, shown while a panel's first read is pending. */
function Loading({ label = "Loading…", className, ...props }: { label?: string } & ComponentProps<"p">) {
  return (
    <p {...props} className={cn("flex items-center gap-1.5 px-2 text-muted-foreground", className)}>
      <Spinner />
      {label}
    </p>
  )
}

export { Loading, Spinner }
