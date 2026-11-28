"use client"

// One WebSocket per open team. The server sends invalidation hints
// ({type: "changed", topics}); we refetch those queries. On every (re)connect we
// refetch the whole team, which is how late joins, refreshes and reconnects
// recover the current state.

import { useQueryClient } from "@tanstack/react-query"
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"

import { socketUrl } from "./api"

export type LiveStatus = "connecting" | "open" | "closed"

const LiveContext = createContext<LiveStatus>("closed")

export function useLiveStatus() {
  return useContext(LiveContext)
}

export function TeamLive({ teamId, children }: { teamId: string; children: ReactNode }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState<LiveStatus>("connecting")

  useEffect(() => {
    let ws: WebSocket | null = null
    let retry = 0
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined
    let lastHeard = 0

    const reconnect = () => {
      clearInterval(ping)
      setStatus("closed")
      if (stopped) return
      timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 10_000))
    }

    const connect = () => {
      setStatus("connecting")
      ws = new WebSocket(socketUrl(teamId))
      ws.onopen = () => {
        retry = 0
        setStatus("open")
        qc.invalidateQueries({ queryKey: ["team", teamId] })
        lastHeard = Date.now()
        // Heartbeat: the server answers each ping. After sleep or a network change a socket can die
        // without a close event; if nothing comes back, drop it and reconnect (which refetches the team).
        ping = setInterval(() => {
          if (Date.now() - lastHeard > 25_000) {
            const dead = ws!
            dead.onclose = dead.onmessage = null
            dead.close()
            reconnect()
          } else ws?.send("ping")
        }, 10_000)
      }
      ws.onmessage = (ev) => {
        lastHeard = Date.now()
        if (ev.data === "pong") return
        try {
          const msg = JSON.parse(ev.data) as { type: string; topics: string[] }
          if (msg.type === "changed") msg.topics.forEach((tp) => qc.invalidateQueries({ queryKey: ["team", teamId, tp] }))
        } catch {}
      }
      ws.onclose = (ev) => {
        if (ev.code === 4403) {
          clearInterval(ping)
          setStatus("closed")
          return
        }
        reconnect()
      }
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(ping)
      ws?.close()
    }
  }, [teamId, qc])

  return <LiveContext.Provider value={status}>{children}</LiveContext.Provider>
}
