import { LoaderCircle } from "lucide-react"
import { cn } from "@/lib/utils"

/** A small spinning circle that says work is in progress. */
function Spinner({ className }: { className?: string }) {
  return <LoaderCircle role="status" aria-label="Working" className={cn("size-3 shrink-0 animate-spin text-muted-foreground", className)} />
}

export { Spinner }
