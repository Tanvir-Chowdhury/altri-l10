"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"

import { api, ApiError, getToken, TOKEN_KEY } from "./api"
import type { Me, User } from "./types"

interface Session {
  ready: boolean
  me: Me | undefined
  signIn: (userId: string) => Promise<Me>
  signOut: () => void
}

const SessionContext = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [hasToken, setHasToken] = useState<boolean | null>(null)
  useEffect(() => setHasToken(!!getToken()), [])

  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("/api/me"),
    enabled: !!hasToken,
    retry: (n, e) => !(e instanceof ApiError && e.status === 401) && n < 2,
  })

  const signOut = useCallback(() => {
    try {
      sessionStorage.removeItem(TOKEN_KEY)
    } catch {}
    setHasToken(false)
    qc.clear()
  }, [qc])

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) signOut()
  }, [me.error, signOut])

  const signIn = useCallback(
    async (userId: string) => {
      const res = await api<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: { user_id: userId } })
      try {
        sessionStorage.setItem(TOKEN_KEY, res.token)
      } catch {}
      qc.clear()
      setHasToken(true)
      return qc.fetchQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/me") })
    },
    [qc],
  )

  const ready = hasToken === false || (hasToken === true && !me.isPending)
  return <SessionContext.Provider value={{ ready, me: me.data, signIn, signOut }}>{children}</SessionContext.Provider>
}

export function useSession(): Session {
  const s = useContext(SessionContext)
  if (!s) throw new Error("useSession outside SessionProvider")
  return s
}

/** Redirects to /login when signed out; returns the signed-in session data. */
export function useRequireSession(): Me | undefined {
  const { ready, me } = useSession()
  const router = useRouter()
  useEffect(() => {
    if (ready && !me) router.replace("/login")
  }, [ready, me, router])
  return me
}
