"use client"

import { ArrowLeft, ArrowRight, Loader2, Play, Square } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { StatusMark } from "@/components/status"
import { IssuesSection } from "@/components/team/issues"
import { ScorecardSection } from "@/components/team/scorecard"
import { useTeamCtx } from "@/components/team/team-context"
import { TodoRow } from "@/components/team/todos"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { UserAvatar } from "@/components/user-avatar"
import { fmtClock, fmtDay, fmtTs } from "@/lib/format"
import {
  useActiveMeeting,
  useAdvanceMeeting,
  useEndMeeting,
  useIssues,
  useJoinMeeting,
  useMeeting,
  useMeetingSummary,
  useRateMeeting,
  useScorecard,
  useStartMeeting,
  useTodos,
} from "@/lib/queries"
import { useSession } from "@/lib/session"
import type { Meeting } from "@/lib/types"
import { cn } from "@/lib/utils"

export default function MeetingPage() {
  const { teamId } = useTeamCtx()
  const active = useActiveMeeting(teamId)
  // Remember the meeting we were in, so attendees land on its summary when it ends.
  const [lastId, setLastId] = useState<string>()
  const current = active.data?.meeting
  useEffect(() => {
    if (current) setLastId(current.id)
  }, [current])
  const last = useMeeting(teamId, !current ? lastId : undefined)

  if (active.isPending) return <PageSkeleton />
  if (current) return <LiveMeeting meeting={current} serverNow={active.data!.server_now} fetchedAt={active.dataUpdatedAt} />
  if (last.data?.ended_at) return <Summary meetingId={last.data.id} />
  return <NoMeeting />
}

function PageSkeleton() {
  return (
    <main className="mx-auto max-w-[1400px] space-y-6 px-4 py-8 sm:px-6">
      <Skeleton className="h-24 rounded-lg" />
      <Skeleton className="h-[420px] rounded-lg" />
    </main>
  )
}

function NoMeeting() {
  const { teamId, canWrite, info } = useTeamCtx()
  const start = useStartMeeting(teamId)
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-16 sm:px-6 sm:py-24">
      <p className="eyebrow">{info.name} · Level 10</p>
      <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
        No meeting in progress<span className="text-faint">.</span>
      </h1>
      <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
        {canWrite
          ? "Start the meeting to facilitate it. Teammates join from their own browsers and follow your agenda live."
          : "When a teammate starts the meeting, this page joins it automatically."}
      </p>
      <div className="mt-8 flex gap-2">
        {canWrite && (
          <Button onClick={() => start.mutate()} disabled={start.isPending} data-testid="start-meeting">
            {start.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-3.5 fill-current" aria-hidden />}
            Start Level 10
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href={`/teams/${teamId}`}>
            <ArrowLeft className="size-4" aria-hidden />
            Team page
          </Link>
        </Button>
      </div>
      <AgendaPreview />
    </main>
  )
}

function AgendaPreview() {
  const rows = [
    ["01", "Scorecard", "5 min", "Review last week's numbers; flag off-track ones as Issues."],
    ["02", "IDS", "60 min", "Identify, discuss, solve. Work the Issues list in order."],
    ["03", "Conclude", "10 min", "Recap new To-Dos, rate the meeting 1–10."],
  ]
  return (
    <ol className="mt-16 grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
      {rows.map(([n, name, mins, what]) => (
        <li key={n} className="bg-card p-5">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[11px] text-faint">{n}</span>
            <span className="font-mono text-[11px] text-muted-foreground">{mins}</span>
          </div>
          <div className="mt-6 text-base font-semibold tracking-[-0.01em]">{name}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{what}</p>
        </li>
      ))}
    </ol>
  )
}

/** Server-anchored clock: the server's "now" plus local elapsed time since we received it. */
function useServerNow(serverNow: string, fetchedAt: number) {
  const offset = Date.parse(serverNow) - fetchedAt
  const [now, setNow] = useState(() => Date.now() + offset)
  useEffect(() => {
    setNow(Date.now() + offset)
    const id = setInterval(() => setNow(Date.now() + offset), 250)
    return () => clearInterval(id)
  }, [offset])
  return now
}

const SECTION_HELP: Record<string, string> = {
  scorecard: "Read out last week's numbers. Anything red becomes an Issue; don't discuss it yet.",
  ids: "Work the Issues top-down: Identify, Discuss, Solve. Add To-Dos for follow-ups.",
  conclude: "Recap the new To-Dos, then everyone rates the meeting from 1 to 10.",
}

function LiveMeeting({ meeting, serverNow, fetchedAt }: { meeting: Meeting; serverNow: string; fetchedAt: number }) {
  const { teamId, user, canWrite, info } = useTeamCtx()
  const { me } = useSession()
  const join = useJoinMeeting(teamId)
  const advance = useAdvanceMeeting(teamId)
  const end = useEndMeeting(teamId)
  const now = useServerNow(serverNow, fetchedAt)
  const joined = useRef<string | null>(null)

  const myId = me?.user.id
  const isFacilitator = myId === meeting.facilitator_id
  useEffect(() => {
    if (myId && !meeting.attendee_ids.includes(myId) && joined.current !== meeting.id) {
      joined.current = meeting.id
      join.mutate(meeting.id)
    }
  }, [meeting.id, meeting.attendee_ids, myId]) // eslint-disable-line react-hooks/exhaustive-deps

  const idx = meeting.sections.findIndex((s) => s.key === meeting.section)
  const section = meeting.sections[idx]
  const elapsed = now - Date.parse(meeting.section_started_at)
  const planned = section.minutes * 60_000
  const over = elapsed > planned
  const isLast = idx === meeting.sections.length - 1

  return (
    <main>
      {/* Control bar: section, timer and the facilitator's controls stay in view while the content scrolls */}
      <div className="sticky top-14 z-20 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1400px] px-4 pt-4 pb-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="eyebrow flex items-center gap-2">
                <span className="live-dot size-1.5 rounded-full bg-signal" aria-hidden />
                Live · {info.name} · started {fmtTs(meeting.started_at)}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em]" data-testid="meeting-section" data-section={meeting.section}>
                <span className="mr-2 font-mono text-base font-normal text-faint">{String(idx + 1).padStart(2, "0")}</span>
                {section.label}
              </h1>
              <p className="mt-1 max-w-xl text-[13px] text-muted-foreground">
                {over ? (
                  <span className="text-danger">
                    {isFacilitator
                      ? `Time's up for this section. Sections don't move on by themselves: ${isLast ? "end the meeting" : `go to ${meeting.sections[idx + 1].label}`} when the team is ready.`
                      : `Over time. Waiting for ${user(meeting.facilitator_id)?.name ?? "the facilitator"} to move on.`}
                  </span>
                ) : (
                  <>
                    {SECTION_HELP[meeting.section] ?? ""}
                    {isFacilitator && " You're facilitating: move the team on when ready."}
                  </>
                )}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-4">
              <div className="text-right" role="timer" aria-live="off" data-testid="section-timer" data-over={over}>
                <div className={cn("font-mono text-[2rem] leading-none font-medium tracking-[-0.04em] tabular", over && "text-danger")}>
                  {over ? `+${fmtClock(elapsed - planned)}` : fmtClock(planned - elapsed)}
                </div>
                <div className={cn("eyebrow mt-1", over && "text-danger")}>{over ? "Over time" : `Left of ${section.minutes} min`}</div>
              </div>
              {isFacilitator ? (
                <div className="flex gap-2">
                  {!isLast && (
                    <Button onClick={() => advance.mutate(meeting.id)} disabled={advance.isPending} data-testid="advance">
                      {meeting.sections[idx + 1].label}
                      <ArrowRight className="size-4" aria-hidden />
                    </Button>
                  )}
                  <Button variant={isLast ? "default" : "outline"} onClick={() => end.mutate(meeting.id)} disabled={end.isPending} data-testid="end-meeting">
                    <Square className="size-3 fill-current" aria-hidden />
                    End
                  </Button>
                </div>
              ) : (
                <span className="hidden max-w-[160px] text-[13px] leading-snug text-muted-foreground sm:block">
                  {user(meeting.facilitator_id)?.name} is facilitating
                </span>
              )}
            </div>
          </div>
          <Timeline meeting={meeting} idx={idx} elapsed={elapsed} />
        </div>
      </div>

      <div className="mx-auto grid max-w-[1400px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          {meeting.section === "scorecard" && <ScorecardSection focusWeek={meeting.scorecard_week} />}
          {meeting.section === "ids" && <IssuesSection large />}
          {meeting.section === "conclude" && <Conclude meeting={meeting} canRate={canWrite && !!myId && meeting.attendee_ids.includes(myId)} />}
        </div>
        <Attendees meeting={meeting} />
      </div>
    </main>
  )
}

/** One bar for the whole agenda. Segment width follows planned minutes, with a floor so short sections stay legible. */
function Timeline({ meeting, idx, elapsed }: { meeting: Meeting; idx: number; elapsed: number }) {
  return (
    <ol className="mt-4 flex gap-1" aria-label="Agenda">
      {meeting.sections.map((s, i) => {
        const state = i < idx ? "done" : i === idx ? "current" : "next"
        const pct = state === "done" ? 100 : state === "current" ? Math.min(100, (elapsed / (s.minutes * 60_000)) * 100) : 0
        const over = state === "current" && elapsed > s.minutes * 60_000
        return (
          <li
            key={s.key}
            className="min-w-[96px] sm:min-w-[124px]"
            style={{ flexGrow: s.minutes, flexBasis: 0 }}
            aria-current={state === "current" ? "step" : undefined}
            data-testid={`agenda-${s.key}`}
            data-state={state}
          >
            <div className={cn("mb-1.5 flex items-baseline justify-between gap-2 text-[11px]", state === "next" ? "text-faint" : "text-foreground")}>
              <span className="truncate font-medium">
                <span className="mr-1.5 font-mono text-faint">{String(i + 1).padStart(2, "0")}</span>
                {s.label}
              </span>
              <span className="font-mono text-faint">{s.minutes}m</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full transition-[width] duration-300", over ? "bg-danger" : state === "done" ? "bg-foreground/45" : "bg-foreground")}
                style={{ width: `${pct}%` }}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Attendees({ meeting }: { meeting: Meeting }) {
  const { user } = useTeamCtx()
  return (
    <aside aria-labelledby="attendees-title" className="lg:sticky lg:top-[200px] lg:self-start">
      <h2 id="attendees-title" className="eyebrow mb-3 flex justify-between">
        Attendees <span className="tabular">{meeting.attendee_ids.length}</span>
      </h2>
      <ul className="divide-y rounded-lg border bg-card" data-testid="attendees">
        {meeting.attendee_ids.map((id) => (
          <li key={id} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
            <UserAvatar user={user(id)} size="sm" tooltip={false} />
            <span className="min-w-0 flex-1 truncate">{user(id)?.name ?? id}</span>
            {id === meeting.facilitator_id && <span className="eyebrow text-[10px]">Fac.</span>}
            {meeting.ratings[id] !== undefined && <span className="font-mono text-xs tabular">{meeting.ratings[id]}</span>}
          </li>
        ))}
      </ul>
    </aside>
  )
}

function Conclude({ meeting, canRate }: { meeting: Meeting; canRate: boolean }) {
  const { teamId } = useTeamCtx()
  const { me } = useSession()
  const rate = useRateMeeting(teamId)
  const mine = me ? meeting.ratings[me.user.id] : undefined
  const rated = Object.keys(meeting.ratings).length
  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <section aria-labelledby="recap-title">
        <div className="mb-3 flex items-baseline gap-3">
          <span className="eyebrow">03.1</span>
          <h2 id="recap-title" className="text-base font-semibold tracking-[-0.01em]">
            New To-Dos
          </h2>
          <span className="text-[13px] text-muted-foreground">Recap owners and due dates</span>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {meeting.new_todos.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">No To-Dos were created in this meeting.</p>
          ) : (
            <ul className="divide-y" data-testid="new-todos">
              {meeting.new_todos.map((t) => (
                <TodoRow key={t.id} todo={t} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="rate-title">
        <div className="mb-3 flex items-baseline gap-3">
          <span className="eyebrow">03.2</span>
          <h2 id="rate-title" className="text-base font-semibold tracking-[-0.01em]">
            Rate the meeting
          </h2>
        </div>
        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-end justify-between gap-3">
            <span className="font-mono text-6xl leading-none font-medium tracking-[-0.05em] tabular" data-testid="meeting-rating">
              {meeting.rating !== null ? meeting.rating.toFixed(1) : "—"}
            </span>
            <span className="eyebrow pb-1">
              Avg · {rated} rating{rated === 1 ? "" : "s"}
            </span>
          </div>
          {canRate ? (
            <>
              <div className="mt-6 grid grid-cols-10 gap-px overflow-hidden rounded-md border bg-border" role="radiogroup" aria-label="Your rating">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    role="radio"
                    aria-checked={mine === n}
                    onClick={() => rate.mutate({ id: meeting.id, rating: n })}
                    disabled={rate.isPending}
                    data-testid={`rate-${n}`}
                    className={cn(
                      "h-11 font-mono text-sm tabular transition-colors duration-150 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      mine === n ? "bg-foreground text-background" : "bg-card hover:bg-accent",
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[13px] text-muted-foreground">You can change it until the meeting ends.</p>
            </>
          ) : (
            <p className="mt-6 text-[13px] text-muted-foreground">Observers follow along but don’t rate.</p>
          )}
        </div>
      </section>
    </div>
  )
}

function Summary({ meetingId }: { meetingId: string }) {
  const { teamId, user, info } = useTeamCtx()
  const s = useMeetingSummary(teamId, meetingId, true)
  const sc = useScorecard(teamId)
  const solved = useIssues(teamId, "solved")
  const todos = useTodos(teamId)
  const name = (id: string) => sc.data?.measurables.find((m) => m.id === id)?.name ?? id

  if (!s.data) return <PageSkeleton />
  const d = s.data
  return (
    <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6" data-testid="meeting-summary">
      <p className="eyebrow">
        {info.name} · Ended {fmtTs(d.ended_at)}
      </p>
      <div className="mt-2 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">Meeting summary</h1>
        <div className="flex items-end gap-6">
          <div className="text-right">
            <div className="font-mono text-5xl leading-none font-medium tracking-[-0.05em] tabular">{d.rating !== null ? d.rating.toFixed(1) : "—"}</div>
            <div className="eyebrow mt-1">Rating</div>
          </div>
          <Button asChild variant="outline">
            <Link href={`/teams/${teamId}`}>Back to team</Link>
          </Button>
        </div>
      </div>

      <div className="mt-10 grid gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-2">
        <Block title={`Scorecard · week of ${fmtDay(d.scorecard_week)}`}>
          <ul>
            {Object.entries(d.measurable_status).map(([id, st]) => (
              <li key={id} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                {name(id)}
                <StatusMark status={st} />
              </li>
            ))}
          </ul>
        </Block>
        <Block title={`Attendees · ${d.attendee_ids.length}`}>
          <ul className="space-y-2">
            {d.attendee_ids.map((id) => (
              <li key={id} className="flex items-center gap-2.5 text-[13px]">
                <UserAvatar user={user(id)} size="sm" tooltip={false} />
                {user(id)?.name ?? id}
              </li>
            ))}
          </ul>
        </Block>
        <Block title={`Issues solved · ${d.issues_solved.length}`}>
          <List items={d.issues_solved.map((id) => solved.data?.find((i) => i.id === id)?.title ?? id)} empty="No Issues solved." />
        </Block>
        <Block title={`To-Dos created · ${d.todos_created.length}`}>
          <List items={d.todos_created.map((id) => todos.data?.todos.find((t) => t.id === id)?.title ?? id)} empty="No To-Dos created." />
        </Block>
      </div>
    </main>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-card p-5">
      <h2 className="eyebrow mb-4">{title}</h2>
      {children}
    </section>
  )
}

function List({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-[13px] text-muted-foreground">{empty}</p>
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="text-[13px]">
          {t}
        </li>
      ))}
    </ul>
  )
}
