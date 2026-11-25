"use client"

import { Check, CheckSquare, CornerDownRight } from "lucide-react"

import { Skeleton } from "@/components/ui/skeleton"
import { UserAvatar } from "@/components/user-avatar"
import { fmtDay, fmtTs } from "@/lib/format"
import { useIssues, useTodos, useToggleTodo } from "@/lib/queries"
import type { Completion, Todo } from "@/lib/types"
import { cn } from "@/lib/utils"

import { EmptyState, SectionCard } from "./section-card"
import { useTeamCtx } from "./team-context"

export function TodosSection() {
  const { teamId } = useTeamCtx()
  const q = useTodos(teamId)
  const todos = q.data
    ? // Open first (soonest due first), then done (most recent first).
      [...q.data.todos].sort(
        (a, b) =>
          Number(!!a.done_at) - Number(!!b.done_at) ||
          (a.done_at ? b.due_date.localeCompare(a.due_date) : a.due_date.localeCompare(b.due_date)) ||
          a.id.localeCompare(b.id),
      )
    : []
  const open = todos.filter((t) => !t.done_at).length
  return (
    <SectionCard
      id="todos"
      index="03"
      title="To-Dos"
      description={q.data ? `${open} open · ${todos.length - open} done` : undefined}
      hint="Short action items, due a week after they're created. Tick the box when done. The team aims to finish 90% each week."
    >
      {q.data && <CompletionBar completion={q.data.completion} week={q.data.last_closed_week} />}
      {q.isPending ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : todos.length === 0 ? (
        <EmptyState icon={CheckSquare} title="No To-Dos yet" hint="Add follow-ups from an Issue." />
      ) : (
        <ul className="max-h-[560px] divide-y overflow-y-auto" data-testid="todos">
          {todos.map((t) => (
            <TodoRow key={t.id} todo={t} />
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

export function CompletionBar({ completion, week }: { completion: Completion | null; week: string }) {
  const pct = completion?.rate_percent ?? 0
  return (
    <div className="border-b bg-surface px-4 py-3.5" data-testid="todo-completion">
      <div className="flex items-baseline justify-between gap-2">
        <span className="eyebrow">Completion · week of {fmtDay(week)}</span>
        {completion ? (
          <span className={cn("font-mono text-sm font-medium tabular", completion.meets_target ? "text-success" : "text-danger")}>
            {pct}% <span className="text-muted-foreground">{completion.done}/{completion.due}</span>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">Nothing was due</span>
        )}
      </div>
      <div className="relative mt-2.5 h-1 rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="To-Do completion rate">
        <div className={cn("h-full rounded-full transition-[width] duration-500", completion?.meets_target ? "bg-success" : "bg-danger")} style={{ width: `${pct}%` }} />
        <span className="absolute -top-1 h-3 w-px bg-foreground" style={{ left: "90%" }} aria-hidden />
      </div>
      <div className="relative mt-1 h-3.5 font-mono text-[10px] text-faint">
        <span className="absolute -translate-x-1/2" style={{ left: "90%" }}>90</span>
      </div>
    </div>
  )
}

export function TodoRow({ todo, readOnly = false }: { todo: Todo; readOnly?: boolean }) {
  const { teamId, canWrite, user } = useTeamCtx()
  const toggle = useToggleTodo(teamId)
  const issues = useIssues(teamId, "open")
  const solved = useIssues(teamId, "solved")
  const source = todo.source_issue_id
    ? [...(issues.data ?? []), ...(solved.data ?? [])].find((i) => i.id === todo.source_issue_id)
    : undefined
  const done = !!todo.done_at
  const editable = canWrite && !readOnly
  return (
    <li className="flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-surface" data-testid={`todo-${todo.id}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${done ? "Undo" : "Mark done"}: ${todo.title}`}
        disabled={!editable}
        onClick={() => toggle.mutate({ id: todo.id, done: !done })}
        className={cn(
          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          done ? "border-foreground bg-foreground text-background" : "border-foreground/35 hover:border-foreground",
          !editable && "cursor-default opacity-70",
        )}
      >
        {done && <Check className="size-3" strokeWidth={3} aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm leading-snug", done && "text-muted-foreground line-through decoration-muted-foreground/50")}>{todo.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className={cn("font-mono text-[11px] tabular", todo.overdue && "text-danger")}>
            {todo.overdue ? "Overdue · " : "Due "}
            {fmtDay(todo.due_date)}
          </span>
          {done && <span className="font-mono text-[11px]">Done {fmtTs(todo.done_at!)}</span>}
          {todo.source_issue_id && (
            <span className="inline-flex min-w-0 items-center gap-1" title={source?.title}>
              <CornerDownRight className="size-3 shrink-0" aria-hidden />
              <span className="max-w-[180px] truncate">{source?.title ?? "Issue"}</span>
            </span>
          )}
        </div>
      </div>
      <UserAvatar user={user(todo.owner_id)} size="sm" />
    </li>
  )
}
