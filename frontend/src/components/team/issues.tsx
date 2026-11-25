"use client"

import { BarChart3, CheckCircle2, ListPlus, Loader2, Plus } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { OwnerChip } from "@/components/user-avatar"
import { fmtDay, fmtTs } from "@/lib/format"
import { useAddTodo, useCreateIssue, useIssues, useScorecard, useSetPriority, useSolveIssue } from "@/lib/queries"
import type { Issue } from "@/lib/types"
import { cn } from "@/lib/utils"

import { EmptyState, SectionCard } from "./section-card"
import { useTeamCtx } from "./team-context"

// Urgency reads from weight, not a rainbow: P5 is the only colored priority.
const PRIORITY_TONE: Record<number, string> = {
  5: "border-danger/40 text-danger",
  4: "border-foreground/30 text-foreground",
  3: "text-foreground",
  2: "text-muted-foreground",
  1: "text-faint",
}

/** Issues list in Issue order, with create / prioritize / solve / add To-Do. Reused in the meeting's IDS. */
export function IssuesSection({ large = false }: { large?: boolean }) {
  const { teamId, canWrite } = useTeamCtx()
  const [tab, setTab] = useState<"open" | "solved">("open")
  const open = useIssues(teamId, "open")
  const solved = useIssues(teamId, "solved")
  const q = tab === "open" ? open : solved

  return (
    <SectionCard
      id="issues"
      index="02"
      title="Issues"
      description="Most urgent first"
      hint="Problems the team solves together in the meeting. Set a priority from 5 (most urgent) to 1; solving needs a short note. Add To-Dos for any follow-up work."
      actions={
        <Tabs value={tab} onValueChange={(v) => setTab(v as "open" | "solved")}>
          <TabsList className="h-8">
            <TabsTrigger value="open" data-testid="issues-tab-open">
              Open{open.data && <span className="ml-1.5 tabular text-muted-foreground">{open.data.length}</span>}
            </TabsTrigger>
            <TabsTrigger value="solved">Solved</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      {tab === "open" && canWrite && <CreateIssue />}
      {q.isPending ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : q.data?.length === 0 ? (
        <EmptyState icon={CheckCircle2} title={tab === "open" ? "No open Issues" : "Nothing solved yet"} hint={tab === "open" ? "Add one above, or flag an off-track score." : undefined} />
      ) : (
        <ol className="divide-y" data-testid={`issues-${tab}`}>
          {q.data?.map((i) => (tab === "open" ? <OpenIssue key={i.id} issue={i} large={large} /> : <SolvedIssue key={i.id} issue={i} />))}
        </ol>
      )}
    </SectionCard>
  )
}

function CreateIssue() {
  const { teamId } = useTeamCtx()
  const create = useCreateIssue(teamId)
  const [title, setTitle] = useState("")
  const [priority, setPriority] = useState("none")
  return (
    <form
      className="flex flex-col gap-2 border-b bg-surface p-2.5 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return
        create.mutate(
          { title: title.trim(), priority: priority === "none" ? null : Number(priority) },
          { onSuccess: () => (setTitle(""), setPriority("none")) },
        )
      }}
    >
      <Label htmlFor="new-issue" className="sr-only">
        New Issue title
      </Label>
      <Input id="new-issue" placeholder="Raise an Issue…" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className="h-9 flex-1 bg-card" />
      <div className="flex gap-2">
        <PrioritySelect value={priority} onChange={setPriority} className="h-9 w-[132px] bg-card" />
        <Button type="submit" disabled={!title.trim() || create.isPending} className="h-9">
          {create.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
          Add
        </Button>
      </div>
    </form>
  )
}

function PrioritySelect({ value, onChange, className, disabled, label = "Priority" }: { value: string; onChange: (v: string) => void; className?: string; disabled?: boolean; label?: string }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className={className} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">No priority</SelectItem>
        {[5, 4, 3, 2, 1].map((p) => (
          <SelectItem key={p} value={String(p)}>
            Priority {p}
            {p === 5 ? " · most urgent" : p === 1 ? " · least" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function SourceChip({ issue }: { issue: Issue }) {
  const { teamId } = useTeamCtx()
  const sc = useScorecard(teamId)
  if (!issue.source) return null
  const name = sc.data?.measurables.find((m) => m.id === issue.source!.measurable_id)?.name ?? issue.source.measurable_id
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
      <BarChart3 className="size-3" aria-hidden />
      {name} · {fmtDay(issue.source.week_start)}
    </span>
  )
}

function OpenIssue({ issue, large }: { issue: Issue; large: boolean }) {
  const { teamId, canWrite, user } = useTeamCtx()
  const setPriority = useSetPriority(teamId)
  const [dialog, setDialog] = useState<"solve" | "todo" | null>(null)
  return (
    <li className={cn("group flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-surface sm:flex-row sm:items-center", large && "py-4")} data-testid={`issue-${issue.id}`}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className={cn(
            "inline-flex h-5 min-w-8 shrink-0 items-center justify-center rounded-sm border border-transparent px-1 font-mono text-[11px] font-semibold tabular",
            issue.priority ? PRIORITY_TONE[issue.priority] : "border-dashed border-border text-faint",
          )}
          aria-label={issue.priority ? `Priority ${issue.priority}` : "No priority"}
        >
          {issue.priority ? `P${issue.priority}` : "—"}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-medium leading-snug", large && "text-base")}>{issue.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{user(issue.owner_id)?.name}</span>
            <span className="font-mono text-[11px]">{fmtTs(issue.created_at)}</span>
            <SourceChip issue={issue} />
          </div>
        </div>
      </div>
      {canWrite && (
        <div className="flex shrink-0 items-center gap-2 pl-8 sm:pl-0">
          <PrioritySelect
            value={issue.priority ? String(issue.priority) : "none"}
            onChange={(v) => setPriority.mutate({ id: issue.id, priority: v === "none" ? null : Number(v) })}
            disabled={setPriority.isPending}
            className="h-8 w-[124px]"
            label={`Priority for ${issue.title}`}
          />
          <Button variant="outline" size="sm" className="h-8" onClick={() => setDialog("todo")} aria-label={`Add To-Do for ${issue.title}`}>
            <ListPlus className="size-4" aria-hidden />
            <span className="hidden lg:inline">Add To-Do</span>
          </Button>
          <Button size="sm" className="h-8" onClick={() => setDialog("solve")} data-testid={`solve-${issue.id}`}>
            <CheckCircle2 className="size-4" aria-hidden />
            Solve
          </Button>
        </div>
      )}
      <SolveDialog issue={issue} open={dialog === "solve"} onOpenChange={(o) => setDialog(o ? "solve" : null)} />
      <TodoDialog issue={issue} open={dialog === "todo"} onOpenChange={(o) => setDialog(o ? "todo" : null)} />
    </li>
  )
}

function SolvedIssue({ issue }: { issue: Issue }) {
  const { user } = useTeamCtx()
  return (
    <li className="flex gap-3 px-4 py-3">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Solved" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium leading-snug">{issue.title}</p>
        {issue.resolution_note && <p className="mt-1 border-l-2 pl-2.5 text-[13px] text-muted-foreground">{issue.resolution_note}</p>}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <OwnerChip user={user(issue.owner_id)} />
          <span className="font-mono text-[11px]">Solved {fmtTs(issue.solved_at!)}</span>
          <SourceChip issue={issue} />
        </div>
      </div>
    </li>
  )
}

function SolveDialog({ issue, open, onOpenChange }: { issue: Issue; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { teamId } = useTeamCtx()
  const solve = useSolveIssue(teamId)
  const [note, setNote] = useState("")
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            solve.mutate({ id: issue.id, note: note.trim() }, { onSuccess: () => (setNote(""), onOpenChange(false)) })
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>Solve Issue</DialogTitle>
            <DialogDescription>{issue.title}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`note-${issue.id}`}>Resolution note</Label>
            <Textarea id={`note-${issue.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did the team decide?" required maxLength={2000} rows={3} autoFocus />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!note.trim() || solve.isPending}>
              {solve.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Mark solved
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function TodoDialog({ issue, open, onOpenChange }: { issue: Issue; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { teamId, assignable, info } = useTeamCtx()
  const add = useAddTodo(teamId)
  const [title, setTitle] = useState("")
  const [owner, setOwner] = useState("")
  const due = new Date(`${info.today}T00:00:00Z`)
  due.setUTCDate(due.getUTCDate() + 7)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add.mutate({ issueId: issue.id, title: title.trim(), owner_id: owner }, { onSuccess: () => (setTitle(""), setOwner(""), onOpenChange(false)) })
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>Add a To-Do</DialogTitle>
            <DialogDescription>Linked to “{issue.title}”, due {fmtDay(due.toISOString().slice(0, 10))} (7 days).</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`todo-${issue.id}`}>Title</Label>
            <Input id={`todo-${issue.id}`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus />
          </div>
          <div className="grid gap-2">
            <Label>Owner</Label>
            <Select value={owner} onValueChange={setOwner}>
              <SelectTrigger aria-label="Owner" className="w-full">
                <SelectValue placeholder="Choose an owner" />
              </SelectTrigger>
              <SelectContent>
                {assignable.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!title.trim() || !owner || add.isPending}>
              {add.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Add To-Do
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
