"use client"

import { ShieldAlert } from "lucide-react"
import Link from "next/link"
import { use, type ReactNode } from "react"

import { AppHeader } from "@/components/app-header"
import { FullPageLoader } from "@/components/loader"
import { TeamProvider } from "@/components/team/team-context"
import { Button } from "@/components/ui/button"
import { useTeam } from "@/lib/queries"
import { TeamLive } from "@/lib/realtime"
import { useRequireSession } from "@/lib/session"

export default function TeamLayout({ children, params }: { children: ReactNode; params: Promise<{ teamId: string }> }) {
  const { teamId } = use(params)
  const me = useRequireSession()
  if (!me) return <FullPageLoader />
  return (
    <TeamLive teamId={teamId}>
      <AppHeader teamId={teamId} />
      <TeamGate teamId={teamId} fallback={me.teams[0]?.id}>
        {children}
      </TeamGate>
    </TeamLive>
  )
}

function TeamGate({ teamId, fallback, children }: { teamId: string; fallback?: string; children: ReactNode }) {
  const team = useTeam(teamId)
  if (team.isPending) return <FullPageLoader label="Loading team" />
  if (team.isError)
    return (
      <main className="mx-auto grid max-w-md place-items-center px-4 py-24 text-center" data-testid="team-error">
        <span className="grid size-12 place-items-center rounded-full bg-danger-soft text-danger">
          <ShieldAlert className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-xl font-semibold">No access to this team</h1>
        <p className="mt-2 text-sm text-muted-foreground">{team.error.message}. You can only open teams you belong to.</p>
        {fallback && (
          <Button asChild className="mt-6">
            <Link href={`/teams/${fallback}`}>Go to my team</Link>
          </Button>
        )}
      </main>
    )
  return <TeamProvider info={team.data}>{children}</TeamProvider>
}
