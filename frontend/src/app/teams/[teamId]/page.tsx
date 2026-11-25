"use client"

import { ArrowRight, Play } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { ReactNode } from "react"

import { IssuesSection } from "@/components/team/issues"
import { RocksSection } from "@/components/team/rocks"
import { ScorecardSection } from "@/components/team/scorecard"
import { useTeamCtx } from "@/components/team/team-context"
import { TodosSection } from "@/components/team/todos"
import { Button } from "@/components/ui/button"
import { UserAvatar } from "@/components/user-avatar"
import { fmtDay, fmtDayLong } from "@/lib/format"
import { useActiveMeeting, useIssues, useRocks, useScorecard, useStartMeeting, useTodos } from "@/lib/queries"
import { cn } from "@/lib/utils"

export default function TeamPage() {
  const { info } = useTeamCtx()
  return (
    <main className="mx-auto max-w-[1400px] space-y-10 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            {fmtDayLong(info.today)} · Week of {fmtDay(info.current_week)} · {info.quarter.replace("-", " ")}
          </p>
          <h1 className="mt-2 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">{info.name}</h1>
          <div className="mt-4 flex items-center gap-3">
            <div className="flex -space-x-1.5">
              {info.members.map((u) => (
                <UserAvatar key={u.id} user={u} size="sm" className="ring-2 ring-background" />
              ))}
            </div>
            <span className="text-[13px] text-muted-foreground">{info.members.length} members</span>
          </div>
        </div>
        <MeetingCallout />
      </div>

      <StatStrip />
      <ScorecardSection />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-8">
        <IssuesSection />
        <TodosSection />
      </div>
      <RocksSection />
    </main>
  )
}

function MeetingCallout() {
  const { teamId, canWrite } = useTeamCtx()
  const active = useActiveMeeting(teamId)
  const start = useStartMeeting(teamId)
  const router = useRouter()
  const meeting = active.data?.meeting
  if (meeting)
    return (
      <div className="flex items-center gap-4 rounded-lg border bg-card py-2 pr-2 pl-4">
        <span className="live-dot size-2 rounded-full bg-signal" aria-hidden />
        <div className="text-sm">
          <div className="font-medium">Level 10 in progress</div>
          <div className="text-[13px] text-muted-foreground">{meeting.attendee_ids.length} attending</div>
        </div>
        <Button asChild data-testid="join-meeting">
          <Link href={`/teams/${teamId}/meeting`}>
            Join
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      </div>
    )
  if (!canWrite) return <p className="text-sm text-muted-foreground">No meeting in progress. You can join once one starts.</p>
  return (
    <Button
      size="lg"
      className="h-10 px-4"
      disabled={start.isPending || active.isPending}
      data-testid="start-meeting"
      onClick={() => start.mutate(undefined, { onSuccess: () => router.push(`/teams/${teamId}/meeting`) })}
    >
      <Play className="size-3.5 fill-current" aria-hidden />
      Start Level 10
    </Button>
  )
}

/** Four headline numbers in one hairline-divided strip, not four floating cards. */
function StatStrip() {
  const { teamId } = useTeamCtx()
  const sc = useScorecard(teamId)
  const todos = useTodos(teamId)
  const issues = useIssues(teamId, "open")
  const rocks = useRocks(teamId)

  const week = sc.data?.last_closed_week
  const cells = sc.data?.measurables.map((m) => m.cells.find((c) => c.week_start === week)) ?? []
  const onTrack = cells.filter((c) => c?.status === "on_track").length
  const completion = todos.data?.completion
  const rocksOn = rocks.data?.filter((r) => r.status !== "off_track").length ?? 0

  return (
    // gap-px over a border-colored background draws the hairline dividers at every breakpoint.
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
      <Stat label="Measurables on track" sub={week ? `Week of ${fmtDay(week)}` : ""} tone={cells.length ? (onTrack === cells.length ? "good" : "bad") : undefined}>
        {sc.data ? (
          <>
            {onTrack}
            <span className="text-faint">/{cells.length}</span>
          </>
        ) : (
          "—"
        )}
      </Stat>
      <Stat label="To-Do completion" sub="Last week · target 90%" tone={completion ? (completion.meets_target ? "good" : "bad") : undefined}>
        {completion ? (
          <>
            {completion.rate_percent}
            <span className="text-faint">%</span>
          </>
        ) : (
          "—"
        )}
      </Stat>
      <Stat label="Open Issues" sub={`${issues.data?.filter((i) => i.priority === 5).length ?? 0} at priority 5`}>
        {issues.data?.length ?? "—"}
      </Stat>
      <Stat label="Rocks on track" sub="Complete counts as on track" tone={rocks.data ? (rocksOn === rocks.data.length ? "good" : "bad") : undefined}>
        {rocks.data ? (
          <>
            {rocksOn}
            <span className="text-faint">/{rocks.data.length}</span>
          </>
        ) : (
          "—"
        )}
      </Stat>
    </dl>
  )
}

function Stat({ label, sub, tone, children }: { label: string; sub: string; tone?: "good" | "bad"; children: ReactNode }) {
  return (
    <div className="bg-card px-5 py-4">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-3 flex items-baseline gap-2">
        <span className="font-mono text-3xl font-medium tracking-[-0.04em] tabular">{children}</span>
        {tone && <span className={cn("size-1.5 translate-y-[-0.6em] rounded-full", tone === "good" ? "bg-success" : "bg-danger")} aria-label={tone === "good" ? "On target" : "Below target"} role="img" />}
      </dd>
      <dd className="mt-1 text-[13px] text-muted-foreground">{sub}</dd>
    </div>
  )
}
