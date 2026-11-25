"use client"

// Server state lives in TanStack Query. Every mutation invalidates the topics it
// touches; the WebSocket does the same for changes made by other people.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { api } from "./api"
import { useLiveStatus } from "./realtime"
import type { Issue, Meeting, MeetingSummary, Rock, Scorecard, TeamInfo, Todo, TodoList } from "./types"

export type Topic = "info" | "scorecard" | "issues" | "todos" | "rocks" | "meeting"

export const keys = {
  team: (teamId: string) => ["team", teamId] as const,
  topic: (teamId: string, topic: Topic, ...rest: string[]) => ["team", teamId, topic, ...rest] as const,
}

const t = (teamId: string) => `/api/teams/${encodeURIComponent(teamId)}`

// Fall back to polling whenever the socket is down, so nobody sits on stale data.
function usePollWhenOffline() {
  const live = useLiveStatus()
  return live === "open" ? false : 5000
}

export function useTeam(teamId: string) {
  return useQuery({ queryKey: keys.topic(teamId, "info"), queryFn: () => api<TeamInfo>(t(teamId)), retry: false })
}

export function useScorecard(teamId: string) {
  return useQuery({
    queryKey: keys.topic(teamId, "scorecard"),
    queryFn: () => api<Scorecard>(`${t(teamId)}/scorecard`),
    refetchInterval: usePollWhenOffline(),
  })
}

export function useIssues(teamId: string, state: "open" | "solved") {
  return useQuery({
    queryKey: keys.topic(teamId, "issues", state),
    queryFn: () => api<Issue[]>(`${t(teamId)}/issues?state=${state}`),
    refetchInterval: usePollWhenOffline(),
  })
}

export function useTodos(teamId: string) {
  return useQuery({
    queryKey: keys.topic(teamId, "todos"),
    queryFn: () => api<TodoList>(`${t(teamId)}/todos`),
    refetchInterval: usePollWhenOffline(),
  })
}

export function useRocks(teamId: string) {
  return useQuery({ queryKey: keys.topic(teamId, "rocks"), queryFn: () => api<Rock[]>(`${t(teamId)}/rocks`) })
}

export function useActiveMeeting(teamId: string) {
  return useQuery({
    queryKey: keys.topic(teamId, "meeting", "active"),
    queryFn: () => api<{ meeting: Meeting | null; server_now: string }>(`${t(teamId)}/meetings/active`),
    refetchInterval: usePollWhenOffline(),
  })
}

export function useMeeting(teamId: string, meetingId: string | undefined) {
  return useQuery({
    queryKey: keys.topic(teamId, "meeting", meetingId ?? ""),
    queryFn: () => api<Meeting>(`${t(teamId)}/meetings/${meetingId}`),
    enabled: !!meetingId,
    refetchInterval: usePollWhenOffline(),
  })
}

export function useMeetingSummary(teamId: string, meetingId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: keys.topic(teamId, "meeting", meetingId ?? "", "summary"),
    queryFn: () => api<MeetingSummary>(`${t(teamId)}/meetings/${meetingId}/summary`),
    enabled: !!meetingId && enabled,
  })
}

/** Mutation that toasts errors and invalidates the given topics on success. */
function useTeamMutation<V, R>(teamId: string, topics: Topic[], fn: (v: V) => Promise<R>, success?: (r: R, v: V) => string | void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      const msg = success?.(r, v)
      if (msg) toast.success(msg)
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => Promise.all(topics.map((tp) => qc.invalidateQueries({ queryKey: keys.topic(teamId, tp) }))),
  })
}

export function useSaveScore(teamId: string) {
  return useTeamMutation(teamId, ["scorecard"], (v: { measurableId: string; week: string; value: number | null }) =>
    api(`${t(teamId)}/measurables/${v.measurableId}/scores/${v.week}`, { method: "PUT", body: { value: v.value } }),
  )
}

export function useMakeIssue(teamId: string) {
  return useTeamMutation(
    teamId,
    ["scorecard", "issues"],
    (v: { measurableId: string; week: string }) =>
      api<Issue>(`${t(teamId)}/measurables/${v.measurableId}/scores/${v.week}/issue`, { method: "POST" }),
    (issue) => `Issue ready: ${issue.title}`,
  )
}

export function useCreateIssue(teamId: string) {
  return useTeamMutation(
    teamId,
    ["issues"],
    (v: { title: string; priority: number | null }) => api<Issue>(`${t(teamId)}/issues`, { method: "POST", body: v }),
    () => "Issue added",
  )
}

export function useSetPriority(teamId: string) {
  return useTeamMutation(teamId, ["issues"], (v: { id: string; priority: number | null }) =>
    api<Issue>(`${t(teamId)}/issues/${v.id}`, { method: "PATCH", body: { priority: v.priority } }),
  )
}

export function useSolveIssue(teamId: string) {
  return useTeamMutation(
    teamId,
    ["issues", "scorecard", "meeting"],
    (v: { id: string; note: string }) => api<Issue>(`${t(teamId)}/issues/${v.id}/solve`, { method: "POST", body: { note: v.note } }),
    () => "Issue solved",
  )
}

export function useAddTodo(teamId: string) {
  return useTeamMutation(
    teamId,
    ["todos", "meeting"],
    (v: { issueId: string; title: string; owner_id: string }) =>
      api<Todo>(`${t(teamId)}/issues/${v.issueId}/todos`, { method: "POST", body: { title: v.title, owner_id: v.owner_id } }),
    () => "To-Do added",
  )
}

export function useToggleTodo(teamId: string) {
  const qc = useQueryClient()
  const key = keys.topic(teamId, "todos")
  return useMutation({
    mutationFn: (v: { id: string; done: boolean }) => api<Todo>(`${t(teamId)}/todos/${v.id}`, { method: "PATCH", body: { done: v.done } }),
    // Optimistic: flip the checkbox now, roll back on error.
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<TodoList>(key)
      if (prev)
        qc.setQueryData<TodoList>(key, {
          ...prev,
          todos: prev.todos.map((x) => (x.id === v.id ? { ...x, done_at: v.done ? new Date().toISOString() : null, overdue: false } : x)),
        })
      return { prev }
    },
    onError: (e: Error, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev)
      toast.error(e.message)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
}

function useMeetingAction<V>(teamId: string, path: (v: V) => string, method: string, body?: (v: V) => unknown, msg?: string) {
  return useTeamMutation(
    teamId,
    ["meeting"],
    (v: V) => api<Meeting>(`${t(teamId)}/meetings${path(v)}`, { method, body: body?.(v) }),
    () => msg,
  )
}

export const useStartMeeting = (teamId: string) => useMeetingAction<void>(teamId, () => "", "POST", undefined, "Meeting started")
export const useJoinMeeting = (teamId: string) => useMeetingAction<string>(teamId, (id) => `/${id}/join`, "POST")
export const useAdvanceMeeting = (teamId: string) => useMeetingAction<string>(teamId, (id) => `/${id}/advance`, "POST")
export const useEndMeeting = (teamId: string) => useMeetingAction<string>(teamId, (id) => `/${id}/end`, "POST", undefined, "Meeting ended")
export const useRateMeeting = (teamId: string) =>
  useMeetingAction<{ id: string; rating: number }>(teamId, (v) => `/${v.id}/rating`, "PUT", (v) => ({ rating: v.rating }))
