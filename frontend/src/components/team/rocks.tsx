"use client"

import { ChevronDown, Mountain } from "lucide-react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Skeleton } from "@/components/ui/skeleton"
import { StatusMark, statusBg } from "@/components/status"
import { OwnerChip } from "@/components/user-avatar"
import { fmtDay } from "@/lib/format"
import { useRocks } from "@/lib/queries"
import type { Rock } from "@/lib/types"
import { cn } from "@/lib/utils"

import { EmptyState, SectionCard } from "./section-card"
import { useTeamCtx } from "./team-context"

export function RocksSection() {
  const { teamId, info } = useTeamCtx()
  const q = useRocks(teamId)
  return (
    <SectionCard id="rocks" index="04" title="Rocks" description={info.quarter.replace("-", " ")}
      hint="This quarter's big goals. A Rock goes off track when a milestone passes its due date unfinished. Click one to see its milestones."
    >
      {q.isPending ? (
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : q.data?.length === 0 ? (
        <EmptyState icon={Mountain} title="No Rocks this quarter" />
      ) : (
        // Cells draw their own right/bottom hairlines; the -1px overhang is clipped by the section frame.
        <div className="-mr-px -mb-px grid md:grid-cols-2 xl:grid-cols-3">
          {q.data?.map((r) => <RockCard key={r.id} rock={r} />)}
        </div>
      )}
    </SectionCard>
  )
}


function RockCard({ rock }: { rock: Rock }) {
  const { user } = useTeamCtx()
  return (
    <Collapsible className="border-r border-b bg-card" data-testid={`rock-${rock.id}`}>
      <CollapsibleTrigger className="group w-full p-4 text-left transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none">
        <div className="flex items-start gap-2">
          <p className="flex-1 text-sm font-medium leading-snug">{rock.title}</p>
          <StatusMark status={rock.status} />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1 flex-1 rounded-full bg-muted" role="progressbar" aria-valuenow={rock.progress_percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${rock.title} progress`}>
            <div className={cn("h-full rounded-full", statusBg[rock.status])} style={{ width: `${rock.progress_percent}%` }} />
          </div>
          <span className="w-10 text-right font-mono text-[13px] tabular">{rock.progress_percent}%</span>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <OwnerChip user={user(rock.owner_id)} />
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
            {rock.milestones.filter((m) => m.done).length}/{rock.milestones.length} milestones
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </span>
        </div>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {rock.milestones.length === 0 ? (
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">No Milestones.</p>
        ) : (
          <ul className="border-t bg-surface px-4 py-2">
            {rock.milestones.map((m) => (
              <li key={m.id} className="flex items-center gap-2 py-1.5 text-sm">
                <span className={cn("size-2 shrink-0 rounded-full border", m.done ? "border-foreground bg-foreground" : m.past_due ? "border-danger" : "border-foreground/40")} role="img" aria-label={m.done ? "Done" : "Not done"} />
                <span className={cn("flex-1 text-[13px]", m.done && "text-muted-foreground line-through decoration-foreground/30")}>{m.title}</span>
                <span className={cn("font-mono text-[11px] tabular", m.past_due ? "text-danger" : "text-muted-foreground")}>
                  {m.past_due ? "Past due · " : ""}
                  {fmtDay(m.due_date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
