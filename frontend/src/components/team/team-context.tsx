"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"

import type { TeamInfo, User } from "@/lib/types"

interface TeamCtx {
  teamId: string
  info: TeamInfo
  canWrite: boolean
  user: (id: string) => User | undefined
  assignable: User[]
}

const Ctx = createContext<TeamCtx | null>(null)

export function TeamProvider({ info, children }: { info: TeamInfo; children: ReactNode }) {
  const value = useMemo(() => {
    const byId = new Map(info.users.map((u) => [u.id, u]))
    return {
      teamId: info.id,
      info,
      canWrite: info.can_write,
      user: (id: string) => byId.get(id),
      assignable: info.assignable_ids.map((id) => byId.get(id)!).filter(Boolean),
    }
  }, [info])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTeamCtx() {
  const c = useContext(Ctx)
  if (!c) throw new Error("useTeamCtx outside TeamProvider")
  return c
}
