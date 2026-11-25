import type { Goal, Status, User } from "./types"

export const COMPANY_TZ = "America/Chicago"

// Calendar dates ("2026-11-02") are company-time dates; format them as UTC so the day never shifts.
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
const dayLongFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
const tsFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: COMPANY_TZ })

export const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`))
export const fmtDayLong = (d: string) => dayLongFmt.format(new Date(`${d}T00:00:00Z`))
export const fmtTs = (ts: string) => tsFmt.format(new Date(ts))

export function fmtNumber(v: number | null | undefined, unit?: string): string {
  if (v === null || v === undefined) return "—"
  const n = Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 2 })
  if (unit === "%") return `${n}%`
  if (unit === "$k") return `$${n}k`
  return n
}

export function fmtGoal(g: Goal, unit: string): string {
  switch (g.type) {
    case "at_least":
      return `≥ ${fmtNumber(g.value, unit)}`
    case "at_most":
      return `≤ ${fmtNumber(g.value, unit)}`
    case "exactly":
      return `= ${fmtNumber(g.value, unit)}`
    case "between":
      return `${fmtNumber(g.min, unit)} – ${fmtNumber(g.max, unit)}`
  }
}

export const statusLabel: Record<Status, string> = { on_track: "On track", off_track: "Off track", pending: "Pending" }

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

export const roleLabel: Record<User["role"], string> = { admin: "Admin", team_member: "Team Member", observer: "Observer" }

export function fmtClock(ms: number): string {
  const s = Math.floor(Math.abs(ms) / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, "0")
  const ss = String(sec).padStart(2, "0")
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}
