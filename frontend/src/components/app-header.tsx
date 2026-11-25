"use client"

import { Check, ChevronsUpDown, LogOut, Moon, Sun } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import type { ReactNode } from "react"

import { Logo } from "@/components/logo"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { UserAvatar } from "@/components/user-avatar"
import { roleLabel } from "@/lib/format"
import { useLiveStatus } from "@/lib/realtime"
import { useSession } from "@/lib/session"
import { cn } from "@/lib/utils"

export function AppHeader({ teamId, children }: { teamId: string; children?: ReactNode }) {
  const { me, signOut } = useSession()
  const router = useRouter()
  const pathname = usePathname()
  const { resolvedTheme, setTheme } = useTheme()
  const live = useLiveStatus()
  const team = me?.teams.find((t) => t.id === teamId)

  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-4 sm:px-6">
        <Link href={`/teams/${teamId}`} aria-label="Team home" className="rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          <Logo withText={false} className="sm:hidden" />
          <Logo className="hidden sm:inline-flex" />
        </Link>
        <span className="mx-1 hidden text-faint select-none sm:inline" aria-hidden>/</span>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-8 min-w-0 gap-1.5 px-2 text-sm font-medium" data-testid="team-switcher">
              <span className="max-w-[96px] truncate sm:max-w-none">{team?.name ?? "Select team"}</span>
              <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Your teams</DropdownMenuLabel>
            {me?.teams.map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => router.push(`/teams/${t.id}`)}>
                <span className="flex-1">{t.name}</span>
                {t.id === teamId && <Check className="size-4" aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <nav aria-label="Team pages" className="ml-0.5 flex items-center gap-0.5 sm:ml-4">
          {[
            { href: `/teams/${teamId}`, label: "Team" },
            { href: `/teams/${teamId}/meeting`, label: "Meeting" },
          ].map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={pathname === l.href ? "page" : undefined}
              className={cn(
                "rounded-md px-1.5 py-1 text-sm text-muted-foreground sm:px-2 transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                pathname === l.href && "bg-accent text-foreground",
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {children}
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="eyebrow hidden items-center gap-2 px-2 sm:inline-flex"
                role="status"
                data-testid="live-status"
                data-status={live}
              >
                <span className={cn("size-1.5 rounded-full", live === "open" ? "live-dot bg-signal" : "bg-warning")} aria-hidden />
                {live === "open" ? "Live" : live === "connecting" ? "Connecting" : "Offline"}
              </span>
            </TooltipTrigger>
            <TooltipContent>{live === "open" ? "Changes sync instantly" : "Reconnecting; refreshing every 5s meanwhile"}</TooltipContent>
          </Tooltip>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle color theme"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          >
            <Sun className="size-4 dark:hidden" aria-hidden />
            <Moon className="hidden size-4 dark:block" aria-hidden />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="Account menu" className="rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                {me && <UserAvatar user={me.user} tooltip={false} />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <div className="font-medium">{me?.user.name}</div>
                <div className="text-xs font-normal text-muted-foreground">
                  {me && roleLabel[me.user.role]} · {me?.user.email}
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  signOut()
                  router.replace("/login")
                }}
              >
                <LogOut className="size-4" aria-hidden />
                Switch user
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
