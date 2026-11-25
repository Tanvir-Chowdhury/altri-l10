import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { initials } from "@/lib/format"
import type { User } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Neutral initials chip. People are distinguished by name, not by a rainbow. */
export function UserAvatar({ user, size = "md", tooltip = true, className }: { user?: User; size?: "sm" | "md" | "lg"; tooltip?: boolean; className?: string }) {
  const name = user?.name ?? "Unknown"
  const el = (
    <span
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full border bg-secondary font-medium text-secondary-foreground select-none",
        size === "sm" && "size-6 text-[10px]",
        size === "md" && "size-7 text-[11px]",
        size === "lg" && "size-9 text-xs",
        className,
      )}
      aria-label={name}
      role="img"
    >
      {initials(name)}
    </span>
  )
  if (!tooltip) return el
  return (
    <Tooltip>
      <TooltipTrigger asChild>{el}</TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  )
}

export function OwnerChip({ user }: { user?: User }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <UserAvatar user={user} size="sm" tooltip={false} />
      <span className="truncate text-[13px] text-muted-foreground">{user?.name ?? "Unknown"}</span>
    </span>
  )
}
