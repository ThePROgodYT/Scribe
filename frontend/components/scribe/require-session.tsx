"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Brand } from "@/components/scribe/primitives"
import { AccountProvider } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import { signInHref } from "@/lib/auth/return-path"

function Waiting({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background px-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <Brand />
        <p role="status" className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  )
}

/**
 * Nothing private is rendered until a session is known: on the server and while the session is being checked there
 * is only a neutral page. Signed out (or expired) sends the user to sign in, and back here afterwards.
 */
export function RequireSession({ children }: { children: React.ReactNode }) {
  const { status, reason } = useSession()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (status !== "signed-out") return
    if (reason === "closed") router.replace("/account-closed")
    else if (reason === "signed-out") router.replace("/sign-in")
    else router.replace(signInHref(`${pathname}${window.location.search}`, reason === "expired"))
  }, [status, reason, pathname, router])

  if (status === "loading") return <Waiting>Checking your session…</Waiting>
  if (status === "signed-out") return <Waiting>{reason === "closed" ? "Your account is closed. Taking you to the last page…" : "Taking you to sign in…"}</Waiting>
  return <AccountProvider>{children}</AccountProvider>
}
