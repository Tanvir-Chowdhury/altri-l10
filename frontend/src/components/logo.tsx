import { cn } from "@/lib/utils"

/** Wordmark: lowercase name plus a mono "L10" tag. No gradients, no glyph soup. */
export function Logo({ className, withText = true }: { className?: string; withText?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="grid size-6 place-items-center rounded-[5px] bg-primary font-mono text-[10px] font-semibold text-primary-foreground" aria-hidden>
        10
      </span>
      {withText && <span className="text-[15px] font-semibold tracking-[-0.02em]">altri</span>}
    </span>
  )
}
