"use client"

import { useQuery } from "@tanstack/react-query"
import { ArrowUpRight, Loader2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { Logo } from "@/components/logo"
import { UserAvatar } from "@/components/user-avatar"
import { api } from "@/lib/api"
import { roleLabel } from "@/lib/format"
import { useSession } from "@/lib/session"
import type { Role, User } from "@/lib/types"

const GROUPS: { role: Role; note: string }[] = [
  { role: "admin", note: "Every team" },
  { role: "team_member", note: "Own teams · read & write" },
  { role: "observer", note: "Own teams · read only" },
]

const LOOP = [
  ["01", "Measure", "A handful of weekly numbers say whether the business is healthy."],
  ["02", "Commit", "Quarterly Rocks and weekly To-Dos make clear who does what, by when."],
  ["03", "Resolve", "Anything off track becomes an Issue, solved together in the meeting."],
]

export default function LoginPage() {
  const { signIn } = useSession()
  const router = useRouter()
  const [pending, setPending] = useState<string | null>(null)
  const users = useQuery({ queryKey: ["auth-users"], queryFn: () => api<User[]>("/api/auth/users") })

  async function choose(u: User) {
    setPending(u.id)
    try {
      const me = await signIn(u.id)
      router.replace(me.teams[0] ? `/teams/${me.teams[0].id}` : "/")
    } catch (e) {
      toast.error((e as Error).message)
      setPending(null)
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-6xl gap-12 px-5 py-10 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:gap-20 lg:py-16">
      <div className="flex flex-col">
        <Logo />
        <div className="mt-16 lg:mt-auto">
          <p className="eyebrow">Acme Logistics · Level 10</p>
          <h1 className="mt-4 text-[2.5rem] leading-[1.02] font-semibold tracking-[-0.045em] sm:text-[3.25rem] xl:text-[3.75rem]">
            The weekly meeting,
            <br />
            <span className="text-muted-foreground">run on numbers.</span>
          </h1>
          <dl className="mt-12 grid gap-6 border-t pt-6 sm:grid-cols-3 lg:mb-2">
            {LOOP.map(([n, term, def]) => (
              <div key={n}>
                <dt className="flex items-baseline gap-2 text-sm font-medium">
                  <span className="font-mono text-[11px] text-faint">{n}</span>
                  {term}
                </dt>
                <dd className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{def}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <section aria-labelledby="signin-title" className="self-center">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 id="signin-title" className="text-base font-semibold tracking-[-0.01em]">
            Sign in as
          </h2>
          <span className="text-[13px] text-muted-foreground">Seeded demo users</span>
        </div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {users.isPending &&
            Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[52px] animate-pulse border-b last:border-0 bg-muted/40" />)}
          {users.isError && <p className="p-5 text-sm text-danger">Can’t reach the API. Is the backend running on :8000?</p>}
          {users.data &&
            GROUPS.map(({ role, note }) => {
              const list = users.data.filter((u) => u.role === role)
              if (!list.length) return null
              return (
                <div key={role} className="border-b last:border-0">
                  <div className="flex items-baseline justify-between bg-surface px-4 py-2">
                    <span className="eyebrow">{roleLabel[role]}</span>
                    <span className="eyebrow normal-case tracking-normal text-faint">{note}</span>
                  </div>
                  <ul>
                    {list.map((u) => (
                      <li key={u.id} className="border-t">
                        <button
                          onClick={() => choose(u)}
                          disabled={!!pending}
                          data-testid={`login-${u.id}`}
                          className="group flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60"
                        >
                          <UserAvatar user={u} tooltip={false} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{u.name}</span>
                            <span className="block truncate font-mono text-[11px] text-muted-foreground">{u.email}</span>
                          </span>
                          {pending === u.id ? (
                            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
                          ) : (
                            <ArrowUpRight className="size-4 text-faint transition-colors group-hover:text-foreground" aria-hidden />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">Sign-in is per tab: open a second tab as someone else to watch the meeting sync.</p>
      </section>
    </main>
  )
}
