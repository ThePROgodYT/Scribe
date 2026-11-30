"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Brand, MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { safeReturnPath } from "@/lib/auth/return-path"
import { SignInError, type AuthProvider } from "@/lib/auth/types"
import { ApiError } from "@/lib/api/errors"

const inputClass = "h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground/70 aria-[invalid=true]:border-destructive"
const buttonClass = "inline-flex h-10 w-full items-center justify-center rounded-[10px] bg-[#4458d6] px-4 text-sm font-medium text-white hover:bg-[#384bbf] disabled:opacity-60"

function ProviderForm({ provider, onDone }: { provider: AuthProvider; onDone: () => void }) {
  const { signIn } = useSession()
  const id = useId()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<SignInError | null>(null)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const emailError = problem?.kind === "email" ? problem.message : null
  const formError = problem && problem.kind !== "email" ? problem.message : null
  const emailMessageId = `${id}-email-error`
  const formMessageId = `${id}-form-error`

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!email.trim()) {
      setProblem(new SignInError("email"))
      return
    }
    setBusy(true)
    setProblem(null)
    controller.current?.abort()
    controller.current = new AbortController()
    try {
      await signIn(provider.id, { email, password: provider.needsPassword ? password : undefined }, controller.current.signal)
      onDone()
    } catch (e) {
      if (e instanceof ApiError && e.kind === "aborted") return
      setProblem(e instanceof SignInError ? e : new SignInError("unavailable"))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={provider.label} className="flex flex-col gap-3">
      <div>
        <label htmlFor={`${id}-email`} className="mb-1.5 block text-[11px] font-medium">Email address</label>
        <input
          id={`${id}-email`} type="email" name="email" autoComplete="email" inputMode="email" required
          value={email} onChange={(e) => setEmail(e.target.value)}
          aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? emailMessageId : undefined}
          className={inputClass}
        />
        {emailError && <p id={emailMessageId} className="mt-1.5 text-[11px] text-destructive">{emailError}</p>}
      </div>
      {provider.needsPassword && (
        <div>
          <label htmlFor={`${id}-password`} className="mb-1.5 block text-[11px] font-medium">Password</label>
          <input
            id={`${id}-password`} type="password" name="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)}
            aria-describedby={formError ? formMessageId : undefined}
            className={inputClass}
          />
        </div>
      )}
      <div aria-live="polite">
        {formError && <p id={formMessageId} role="alert" className="text-[11px] text-destructive">{formError}</p>}
      </div>
      <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  )
}

export function SignInForm() {
  const { status, reason, providers, configProblems } = useSession()
  const router = useRouter()
  const params = useSearchParams()
  const next = safeReturnPath(params.get("next"))
  const expired = params.get("expired") === "1" || reason === "expired"

  useEffect(() => {
    if (status === "signed-in") router.replace(next)
  }, [status, next, router])

  const supabase = providers.find((p) => p.id === "supabase")
  const development = providers.find((p) => p.id === "development")

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex justify-center"><Brand /></div>
        <section className="scribe-panel p-5 sm:p-6" aria-labelledby="sign-in-title">
          <MiniLabel>Welcome back</MiniLabel>
          <h1 id="sign-in-title" className="mt-2 text-[22px] font-semibold tracking-[-.03em]">Sign in</h1>
          {expired && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">Your session ended. Sign in again and you will return to where you were.</p>}

          {configProblems.length > 0 && <ul role="status" className="mt-3 list-disc rounded-lg bg-[#fbf3eb]/70 py-2 pl-7 pr-3 text-xs leading-5 dark:bg-[#3e3328]/50">{configProblems.map((p) => <li key={p}>{p}</li>)}</ul>}

          {status === "loading" && <p role="status" className="mt-4 text-sm text-muted-foreground">Checking for an existing session…</p>}

          {status !== "loading" && providers.length === 0 && (
            <div className="mt-4 text-sm leading-6" role="status">
              <p className="font-medium">Sign-in is not set up.</p>
              <p className="mt-2 text-muted-foreground">
                This copy of SCRIBE has no sign-in method configured, so there is nothing to sign in to. Whoever runs it needs to set the Supabase
                address and key, or switch on development sign-in. See <code className="text-xs">.env.example</code>.
              </p>
            </div>
          )}

          {status !== "loading" && supabase && (
            <div className="mt-4">
              <ProviderForm provider={supabase} onDone={() => undefined} />
            </div>
          )}

          {status !== "loading" && development && (
            <div className={`${supabase ? "mt-6 " : "mt-4 "}rounded-xl border border-dashed border-[#d3a85e] bg-[#fbf3eb]/60 p-4 dark:bg-[#3e3328]/40`}>
              <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-[#a1774b] dark:text-[#e0bd91]">Development only</p>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                This signs you in as any email address, with no password. It exists for testing on a development server and is not a real account.
              </p>
              <div className="mt-3"><ProviderForm provider={development} onDone={() => undefined} /></div>
            </div>
          )}
        </section>
        <p className="mt-5 text-center text-xs text-muted-foreground"><Link href="/" className="underline-offset-4 hover:underline">Back to the start</Link></p>
      </div>
    </main>
  )
}
