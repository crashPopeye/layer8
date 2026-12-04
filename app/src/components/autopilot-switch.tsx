import { Switch } from "radix-ui";
import { cn } from "@/lib/utils";

/** The labelled on/off switch that turns a workflow's autopilot on or off. */
export function AutopilotSwitch({ on, onToggle, disabled }: { on: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <label
      title="Autopilot: start each step as soon as the previous one finishes"
      className={cn("flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium select-none", on ? "text-foreground" : "text-muted-foreground")}
    >
      <Switch.Root
        checked={on}
        disabled={disabled}
        onCheckedChange={onToggle}
        className="inline-flex h-4 w-7 shrink-0 items-center disabled:opacity-50 rounded-full border border-transparent bg-input transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:bg-primary"
      >
        <Switch.Thumb className="block size-3 rounded-full bg-muted-foreground shadow transition-transform data-[state=checked]:bg-primary-foreground data-[state=checked]:translate-x-3.5 data-[state=unchecked]:translate-x-0.5" />
      </Switch.Root>
      Autopilot
    </label>
  );
}
