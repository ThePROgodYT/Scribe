"use client"

import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { SessionProvider } from "@/components/scribe/session-provider"
import { ThemeProvider } from "@/components/scribe/theme-provider"

/**
 * The app's providers, except on /demo: the demo has no account, no session restore, no API client and no saved theme,
 * so none of them may start there.
 */
export function SiteProviders({ children }: { children: ReactNode }) {
  const path = usePathname()
  if (path === "/demo" || path?.startsWith("/demo/")) return <>{children}</>
  return <ThemeProvider><SessionProvider>{children}</SessionProvider></ThemeProvider>
}
