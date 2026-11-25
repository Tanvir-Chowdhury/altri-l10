"use client"

import { Flag, Link2, Loader2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { StatusMark } from "@/components/status"
import { fmtDay, fmtGoal, fmtNumber, statusLabel } from "@/lib/format"
import { useMakeIssue, useSaveScore, useScorecard } from "@/lib/queries"
import type { Cell, MeasurableRow, Status } from "@/lib/types"
import { cn } from "@/lib/utils"

import { SectionCard } from "./section-card"
import { useTeamCtx } from "./team-context"

const CELL: Record<Status, string> = {
  on_track: "bg-success-soft text-success",
  off_track: "bg-danger-soft text-danger",
  pending: "text-faint",
}

/** Scorecard: Measurables x 13 weeks. Reused as-is in the meeting's Scorecard section. */
export function ScorecardSection({ focusWeek }: { focusWeek?: string }) {
  const { teamId } = useTeamCtx()
  const q = useScorecard(teamId)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Start scrolled to the newest weeks.
  useEffect(() => {
    const el = scrollRef.current
    if (el && q.data) el.scrollLeft = el.scrollWidth
  }, [q.data?.weeks.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const focus = focusWeek ?? q.data?.last_closed_week
  return (
    <SectionCard
      id="scorecard"
      index="01"
      title="Scorecard"
      description={focus ? `Last 13 weeks · reviewing week of ${fmtDay(focus)}` : undefined}
      hint="Each row is a weekly number (a Measurable) checked against its goal. Click a cell to enter or fix a score. Red cells missed the goal: use the flag to add them to Issues."
      actions={
        <div className="hidden items-center gap-4 md:flex">
          <StatusMark status="on_track" />
          <StatusMark status="off_track" />
          <StatusMark status="pending" />
        </div>
      }
    >
      {q.isPending ? (
        <div className="space-y-px p-4">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : q.data && q.data.measurables.length === 0 ? (
        <p className="p-6 text-sm text-muted-foreground">No Measurables for this team.</p>
      ) : q.data ? (
        <div ref={scrollRef} className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="scorecard-table">
            <thead>
              <tr>
                <th scope="col" className="eyebrow sticky left-0 z-10 min-w-[150px] border-b bg-card px-4 py-2.5 text-left font-normal sm:min-w-[230px]">
                  Measurable
                </th>
                <th scope="col" className="eyebrow border-b px-3 py-2.5 text-left font-normal">
                  Goal
                </th>
                {q.data.weeks.map((w) => (
                  <th
                    key={w}
                    scope="col"
                    className={cn(
                      "min-w-[68px] border-b px-1 py-2.5 text-center font-mono text-[11px] font-normal whitespace-nowrap text-muted-foreground tabular",
                      w === focus && "bg-accent text-foreground",
                    )}
                  >
                    {fmtDay(w)}
                    {w === q.data!.current_week && <span className="block text-[10px] text-faint">this week</span>}
                    {w === focus && w !== q.data!.current_week && <span className="block text-[10px] text-faint">last week</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.measurables.map((m) => (
                <Row key={m.id} m={m} focus={focus!} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="p-6 text-sm text-danger">Couldn’t load the Scorecard.</p>
      )}
    </SectionCard>
  )
}

function Row({ m, focus }: { m: MeasurableRow; focus: string }) {
  const { user } = useTeamCtx()
  return (
    <tr className="group/row [&>*]:border-b [&:last-child>*]:border-b-0">
      <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-1.5 text-left font-normal transition-colors group-hover/row:bg-surface">
        <div className="truncate text-[13px] font-medium">{m.name}</div>
        <div className="truncate text-xs text-muted-foreground">{user(m.owner_id)?.name}</div>
      </th>
      <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground tabular">{fmtGoal(m.goal, m.unit)}</td>
      {m.cells.map((c) => (
        <td key={c.week_start} className={cn("px-0.5 py-1", c.week_start === focus && "bg-accent")}>
          <ScoreCell m={m} cell={c} />
        </td>
      ))}
    </tr>
  )
}

function ScoreCell({ m, cell }: { m: MeasurableRow; cell: Cell }) {
  const { teamId, canWrite } = useTeamCtx()
  const save = useSaveScore(teamId)
  const makeIssue = useMakeIssue(teamId)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const label = `${m.name}, week of ${fmtDay(cell.week_start)}: ${fmtNumber(cell.value, m.unit)}, ${statusLabel[cell.status]}`

  function commit() {
    setEditing(false)
    const trimmed = draft.trim()
    const value = trimmed === "" ? null : Number(trimmed)
    if (value !== null && !Number.isFinite(value)) return
    if (value === cell.value) return
    save.mutate({ measurableId: m.id, week: cell.week_start, value })
  }

  if (editing)
    return (
      <input
        autoFocus
        inputMode="decimal"
        aria-label={`Score for ${m.name}, week of ${fmtDay(cell.week_start)}`}
        className="h-8 w-full min-w-[60px] rounded-sm border border-foreground/40 bg-background px-1.5 text-center font-mono text-[13px] tabular outline-none"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit()
          if (e.key === "Escape") setEditing(false)
        }}
      />
    )

  return (
    <div className="group/cell relative" data-testid={`cell-${m.id}-${cell.week_start}`} data-status={cell.status}>
      <button
        type="button"
        disabled={!canWrite}
        aria-label={canWrite ? `Edit ${label}` : label}
        title={statusLabel[cell.status]}
        onClick={() => {
          setDraft(cell.value === null ? "" : String(cell.value))
          setEditing(true)
        }}
        className={cn(
          "flex h-8 w-full items-center justify-center gap-1 rounded-sm font-mono text-[13px] tabular transition-shadow duration-150",
          CELL[cell.status],
          canWrite ? "hover:ring-1 hover:ring-current/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" : "cursor-default",
        )}
      >
        {save.isPending ? (
          <Loader2 className="size-3 animate-spin" aria-hidden />
        ) : cell.value === null ? (
          cell.status === "off_track" ? "missing" : "—"
        ) : (
          fmtNumber(cell.value, m.unit)
        )}
      </button>
      {cell.issue_id ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="absolute -top-1 -right-0.5 grid size-3.5 place-items-center rounded-full bg-foreground text-background" aria-label="Already raised as an Issue">
              <Link2 className="size-2" aria-hidden />
            </span>
          </TooltipTrigger>
          <TooltipContent>Already raised as an Issue</TooltipContent>
        </Tooltip>
      ) : (
        cell.status === "off_track" &&
        canWrite && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Make it an Issue: ${m.name}, week of ${fmtDay(cell.week_start)}`}
                data-testid={`make-issue-${m.id}-${cell.week_start}`}
                disabled={makeIssue.isPending}
                onClick={() => makeIssue.mutate({ measurableId: m.id, week: cell.week_start })}
                className="absolute -top-1.5 -right-1 grid size-5 place-items-center rounded-full border bg-popover text-danger opacity-50 transition-opacity duration-150 group-hover/cell:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {makeIssue.isPending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <Flag className="size-2.5" aria-hidden />}
              </button>
            </TooltipTrigger>
            <TooltipContent>Make it an Issue (add to the IDS list)</TooltipContent>
          </Tooltip>
        )
      )}
    </div>
  )
}
