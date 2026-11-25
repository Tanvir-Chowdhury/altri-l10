// Thin fetch wrapper: bearer token, JSON in/out, API errors surfaced as ApiError.

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"
export const TOKEN_KEY = "altri.token"

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function detail(body: unknown, status: number): string {
  const d = (body as { detail?: unknown })?.detail
  if (typeof d === "string") return d
  if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg).replace(/^Value error, /, "")
  return `Request failed (${status})`
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  const body = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, detail(body, res.status))
  return body as T
}

export function socketUrl(teamId: string): string {
  return `${API_URL.replace(/^http/, "ws")}/api/teams/${encodeURIComponent(teamId)}/ws?token=${encodeURIComponent(getToken() ?? "")}`
}
