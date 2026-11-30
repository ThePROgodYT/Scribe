import { ApiError, errorFromResponse } from "./errors"

export const DEFAULT_API_URL = "http://localhost:8000"
export const DEFAULT_TIMEOUT_MS = 15_000

export type ApiClientOptions = {
  baseUrl?: string
  /** The bearer token for this call, or null when there is none. Called for every request. */
  getToken: () => Promise<string | null> | string | null
  timeoutMs?: number
  fetchImpl?: typeof fetch
  /** Called when the server says the token is missing, expired or invalid (before the error is thrown), with the token this request used. */
  onUnauthenticated?: (error: ApiError, usedToken: string | null) => void
}

export type RequestOptions = {
  body?: unknown
  signal?: AbortSignal
  /** false for the one call that has no token yet (development sign-in). */
  auth?: boolean
  timeoutMs?: number
}

export function normaliseBaseUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim() || DEFAULT_API_URL
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("The API address is not a valid URL.")
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("The API address must be http or https.")
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`
}

export type Me = {
  id: string
  email: string | null
  display_name: string | null
  version: number
  created_at: string
  updated_at: string
}

export type Appearance = "light" | "dark" | "system"
export type Density = "comfortable" | "compact"
export type Language = "en" | "ta" | "hi" | "te" | "ml" | "kn"
export type SpeechRate = 0.75 | 1 | 1.25 | 1.5

export type Preferences = {
  appearance: Appearance
  density: Density
  high_contrast: boolean
  reduced_motion: boolean
  larger_text: boolean
  spoken_feedback: boolean
  speech_rate: SpeechRate
  input_language: Language
  output_language: Language
  interface_language: Language
  semantic_lock: boolean
  knowledge_graph_visible: boolean
  version: number
  updated_at: string
}
export type PreferenceChanges = Partial<Omit<Preferences, "version" | "updated_at">>

export type DevSignInResult = {
  access_token: string
  expires_at: number // seconds since the epoch
  expires_in: number
  user: { id: string; email: string }
}

export function createApiClient(options: ApiClientOptions) {
  const base = normaliseBaseUrl(options.baseUrl)
  const doFetch = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args))

  async function request<T>(method: "GET" | "POST" | "PATCH", path: string, o: RequestOptions = {}): Promise<T> {
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("://")) throw new Error("API paths are relative to the API address.")
    if (o.signal?.aborted) throw new ApiError("aborted", null)
    const headers: Record<string, string> = { Accept: "application/json, application/problem+json" }
    let usedToken: string | null = null
    if (o.auth !== false) {
      const token = await options.getToken()
      if (!token) {
        const error = new ApiError("unauthenticated", null, { reason: "missing" })
        options.onUnauthenticated?.(error, null)
        throw error
      }
      usedToken = token
      headers.Authorization = `Bearer ${token}`
    }
    let body: string | undefined
    if (o.body !== undefined) {
      headers["Content-Type"] = "application/json"
      body = JSON.stringify(o.body)
    }

    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), o.timeoutMs ?? options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    const signal = o.signal ? AbortSignal.any([o.signal, timeout.signal]) : timeout.signal
    const stopped = (): ApiError | null =>
      o.signal?.aborted ? new ApiError("aborted", null) : timeout.signal.aborted ? new ApiError("timeout", null) : null
    try {
      let response: Response
      try {
        response = await doFetch(`${base}${path}`, { method, headers, body, signal, credentials: "omit", cache: "no-store" })
      } catch {
        throw stopped() ?? new ApiError("network", null)
      }
      let parsed: unknown = null
      let readable = true
      try {
        const text = await response.text()
        parsed = text ? JSON.parse(text) : null
      } catch {
        const why = stopped()
        if (why) throw why
        readable = false
      }
      if (!response.ok) {
        const error = errorFromResponse(response.status, parsed)
        if (error.kind === "unauthenticated") options.onUnauthenticated?.(error, usedToken)
        throw error
      }
      if (!readable) throw new ApiError("protocol", response.status)
      return parsed as T
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    request,
    getMe: (signal?: AbortSignal) => request<Me>("GET", "/api/v1/me", { signal }),
    patchMe: (baseVersion: number, changes: { display_name: string }, signal?: AbortSignal) =>
      request<Me>("PATCH", "/api/v1/me", { body: { base_version: baseVersion, ...changes }, signal }),
    getPreferences: (signal?: AbortSignal) => request<Preferences>("GET", "/api/v1/me/preferences", { signal }),
    patchPreferences: (baseVersion: number, changes: PreferenceChanges, signal?: AbortSignal) =>
      request<Preferences>("PATCH", "/api/v1/me/preferences", { body: { base_version: baseVersion, ...changes }, signal }),
    devSignIn: (email: string, signal?: AbortSignal) =>
      request<DevSignInResult>("POST", "/api/v1/auth/dev/sign-in", { body: { email }, auth: false, signal }),
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
