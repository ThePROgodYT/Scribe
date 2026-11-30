import { DEFAULT_API_URL } from "@/lib/api/client"

export type AppConfig = {
  /** null when the address is missing its safety: see `problems`. */
  apiUrl: string | null
  devAuth: boolean
  supabase: { url: string; publishableKey: string } | null
  /** Plain-language reasons something that was set is treated as not configured. */
  problems: string[]
}

/** Passwords and tokens travel to these addresses, so they must be https, except on this computer. */
export function isLoopback(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost")
}

type Env = Record<string, string | undefined>

/** The origin of a web address that is safe to send secrets to, or why not. */
function secureUrl(raw: string | undefined): { url: string | null; insecure: boolean } {
  const value = (raw ?? "").trim()
  if (!value) return { url: null, insecure: false }
  try {
    const url = new URL(value)
    if (url.protocol === "https:") return { url: url.origin, insecure: false }
    if (url.protocol === "http:" && isLoopback(url.hostname)) return { url: url.origin, insecure: false }
    return { url: null, insecure: url.protocol === "http:" }
  } catch {
    return { url: null, insecure: false }
  }
}

/** Reads the public settings. Pure, so it can be tested; `appConfig` below feeds it the real environment. */
export function parseConfig(env: Env): AppConfig {
  const problems: string[] = []
  const api = secureUrl(env.NEXT_PUBLIC_SCRIBE_API_URL)
  const rawApi = (env.NEXT_PUBLIC_SCRIBE_API_URL ?? "").trim()
  let apiUrl: string | null = api.url ?? (rawApi ? null : DEFAULT_API_URL)
  if (rawApi && !api.url) {
    apiUrl = null
    problems.push(api.insecure ? "The SCRIBE server address uses http. Passwords and tokens would travel unencrypted, so it must be https (http is only allowed on this computer)." : "The SCRIBE server address is not a valid web address.")
  }
  const sb = secureUrl(env.NEXT_PUBLIC_SUPABASE_URL)
  const key = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim()
  if ((env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim() && !sb.url) {
    problems.push(sb.insecure ? "The Supabase address uses http. Passwords would travel unencrypted, so it must be https." : "The Supabase address is not a valid web address.")
  }
  return {
    apiUrl,
    devAuth: apiUrl !== null && (env.NEXT_PUBLIC_SCRIBE_DEV_AUTH ?? "").trim() === "1",
    supabase: apiUrl !== null && sb.url && key ? { url: sb.url, publishableKey: key } : null,
    problems,
  }
}

// Each variable is named literally so that Next.js can put it into the browser bundle.
export const appConfig: AppConfig = parseConfig({
  NEXT_PUBLIC_SCRIBE_API_URL: process.env.NEXT_PUBLIC_SCRIBE_API_URL,
  NEXT_PUBLIC_SCRIBE_DEV_AUTH: process.env.NEXT_PUBLIC_SCRIBE_DEV_AUTH,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
})
