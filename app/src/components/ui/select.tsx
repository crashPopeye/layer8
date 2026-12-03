import * as React from "react"
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger, menuItem } from "@/components/ui/dropdown-menu"
import { field } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type Option = string | readonly [value: string, label: string]

/** A single-choice picker that looks like an Input and opens a themed popover list. */
function Select({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "value"> & {
  value: string
  onValueChange: (value: string) => void
  options: readonly Option[]
  placeholder?: string
}) {
  const pairs = options.map((o) => (typeof o === "string" ? ([o, o] as const) : o))
  const label = pairs.find(([v]) => v === value)?.[1]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot="select"
          className={cn(
            field,
            "group flex h-8 items-center justify-between gap-2 text-left transition-colors hover:bg-accent/50 data-[state=open]:border-ring dark:hover:bg-input/50",
            className,
          )}
          {...props}
        >
          <span className={cn("truncate", !label && "text-muted-foreground")}>{label || placeholder}</span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[var(--radix-dropdown-menu-trigger-width)]">
        <DropdownMenuRadioGroup value={value} onValueChange={onValueChange}>
          {pairs.map(([v, l]) => (
            <DropdownMenuPrimitive.RadioItem
              key={v}
              value={v}
              className={cn(menuItem, "justify-between pr-1.5 data-[state=checked]:font-medium", !v && "text-muted-foreground")}
            >
              <span className="truncate">{l}</span>
              <DropdownMenuPrimitive.ItemIndicator>
                <CheckIcon className="text-foreground" />
              </DropdownMenuPrimitive.ItemIndicator>
            </DropdownMenuPrimitive.RadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { Select }
