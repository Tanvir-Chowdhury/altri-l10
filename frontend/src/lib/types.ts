// Wire types for the FastAPI backend. Kept by hand; the API is small and documented at /docs.

export type Role = "admin" | "team_member" | "observer"
export type Status = "on_track" | "off_track" | "pending"
export type RockStatus = "on_track" | "off_track" | "complete"

export interface User {
  id: string
  name: string
  email: string
  role: Role
}

/** A sign-in option: a user plus the teams they belong to. */
export interface LoginUser extends User {
  teams: { id: string; name: string }[]
}

export interface Me {
  user: User
  teams: { id: string; name: string }[]
}

export interface TeamInfo {
  id: string
  name: string
  members: User[]
  assignable_ids: string[]
  users: User[]
  can_write: boolean
  now: string
  today: string
  current_week: string
  last_closed_week: string
  quarter: string
}

export type Goal =
  | { type: "at_least" | "at_most" | "exactly"; value: number }
  | { type: "between"; min: number; max: number }

export interface Cell {
  week_start: string
  value: number | null
  status: Status
  issue_id: string | null
}

export interface MeasurableRow {
  id: string
  name: string
  owner_id: string
  unit: string
  goal: Goal
  cells: Cell[]
}

export interface Scorecard {
  weeks: string[]
  current_week: string
  last_closed_week: string
  measurables: MeasurableRow[]
}

export interface Issue {
  id: string
  title: string
  owner_id: string
  priority: number | null
  created_at: string
  solved_at: string | null
  resolution_note: string | null
  source: { measurable_id: string; week_start: string } | null
}

export interface Todo {
  id: string
  title: string
  owner_id: string
  due_date: string
  done_at: string | null
  source_issue_id: string | null
  created_at: string
  overdue: boolean
}

export interface Completion {
  due: number
  done: number
  rate_percent: number
  meets_target: boolean
}

export interface TodoList {
  todos: Todo[]
  last_closed_week: string
  completion: Completion | null
}

export interface Milestone {
  id: string
  title: string
  due_date: string
  done: boolean
  past_due: boolean
}

export interface Rock {
  id: string
  title: string
  owner_id: string
  quarter: string
  seeded_status: RockStatus
  status: RockStatus
  progress_percent: number
  milestones: Milestone[]
}

export type SectionKey = "scorecard" | "ids" | "conclude"

export interface Meeting {
  id: string
  team_id: string
  facilitator_id: string
  started_at: string
  ended_at: string | null
  section: SectionKey
  section_started_at: string
  sections: { key: SectionKey; label: string; minutes: number }[]
  scorecard_week: string
  attendee_ids: string[]
  ratings: Record<string, number>
  rating: number | null
  new_todos: Todo[]
  server_now: string
}

export interface MeetingSummary {
  id: string
  started_at: string
  ended_at: string
  scorecard_week: string
  measurable_status: Record<string, Status>
  issues_solved: string[]
  todos_created: string[]
  attendee_ids: string[]
  rating: number | null
}
