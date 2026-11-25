import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** Numbered editorial section: a mono index, a title, a hairline-framed body. */
export function SectionCard({
  id,
  index,
  title,
  description,
  hint,
  actions,
  children,
  className,
}: {
  id?: string
  index?: string
  title: string
  description?: ReactNode
  /** One plain-language sentence: what this is and what you can do here. */
  hint?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={cn("min-w-0", className)}>
      <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-baseline gap-3">
          {index && <span className="eyebrow">{index}</span>}
          <h2 id={id ? `${id}-title` : undefined} className="text-base font-semibold tracking-[-0.01em]">
            {title}
          </h2>
          {description && <p className="truncate text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {hint && <p className="-mt-1.5 mb-3 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
      <div className="overflow-hidden rounded-lg border bg-card">{children}</div>
    </section>
  )
}

export function EmptyState({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-6 py-12 text-center" role="status">
      <Icon className="mb-1 size-4 text-faint" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-xs text-[13px] text-muted-foreground">{hint}</p>}
    </div>
  )
}
