"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { FullPageLoader } from "@/components/loader"
import { useSession } from "@/lib/session"

export default function Home() {
  const { ready, me } = useSession()
  const router = useRouter()
  useEffect(() => {
    if (!ready) return
    router.replace(me?.teams[0] ? `/teams/${me.teams[0].id}` : "/login")
  }, [ready, me, router])
  return <FullPageLoader />
}
