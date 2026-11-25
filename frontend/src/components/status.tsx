import { statusLabel } from "@/lib/format"
import type { RockStatus, Status } from "@/lib/types"
import { cn } from "@/lib/utils"

export const statusText: Record<Status | "complete", string> = {
  on_track: "text-success",
  off_track: "text-danger",
  pending: "text-warning",
  complete: "text-foreground",
}

export const statusBg: Record<Status | "complete", string> = {
  on_track: "bg-success",
  off_track: "bg-danger",
  pending: "bg-warning",
  complete: "bg-foreground",
}

const labels: Record<Status | RockStatus, string> = { ...statusLabel, complete: "Complete" }

/** Status mark: a shape plus a word, so color is never the only signal. */
export function StatusMark({ status, className }: { status: Status | RockStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", statusText[status], className)}>
      <span
        className={cn(
          "size-1.5",
          statusBg[status],
          status === "off_track" && "rotate-45",
          status === "pending" && "rounded-full bg-transparent ring-1 ring-current",
          status === "on_track" && "rounded-full",
        )}
        aria-hidden
      />
      {labels[status]}
    </span>
  )
}
