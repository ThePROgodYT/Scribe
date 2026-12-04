"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Brand, MiniLabel } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import { safeReturnPath } from "@/lib/auth/return-path"
import { SignInError, type AuthProvider } from "@/lib/auth/types"
import { ApiError } from "@/lib/api/errors"
import { demoAccount, type DemoAccount } from "@/lib/auth/demo"

const inputClass = "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground aria-[invalid=true]:border-destructive"
const buttonClass = "inline-flex min-h-11 w-full items-center justify-center rounded-[10px] bg-[#4458d6] px-4 text-sm font-medium text-white hover:bg-[#384bbf] disabled:opacity-60"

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
        <label htmlFor={`${id}-email`} className="mb-1.5 block text-xs font-medium">Email address</label>
        <input
          id={`${id}-email`} type="email" name="email" autoComplete="email" inputMode="email" required
          value={email} onChange={(e) => setEmail(e.target.value)}
          aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? emailMessageId : undefined}
          className={inputClass}
        />
        {emailError && <p id={emailMessageId} className="mt-1.5 text-xs text-destructive">{emailError}</p>}
      </div>
      {provider.needsPassword && (
        <div>
          <label htmlFor={`${id}-password`} className="mb-1.5 block text-xs font-medium">Password</label>
          <input
            id={`${id}-password`} type="password" name="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)}
            aria-describedby={formError ? formMessageId : undefined}
            className={inputClass}
          />
        </div>
      )}
      <div aria-live="polite">
        {formError && <p id={formMessageId} role="alert" className="text-xs text-destructive">{formError}</p>}
      </div>
      <button type="submit" disabled={busy} className={buttonClass}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  )
}

/** One button for the shared demo account. Its address and password are shown: they are public on purpose. */
export function DemoBox({ demo, provider }: { demo: DemoAccount; provider: AuthProvider }) {
  const { signIn } = useSession()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const go = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await signIn(provider.id, { email: demo.email, password: demo.password })
    } catch (e) {
      setProblem(e instanceof SignInError ? e.message : "The demo account could not be opened just now. Try again in a minute.")
      setBusy(false)
    }
  }
  return (
    <div data-demo-account className="mt-4 rounded-xl border border-[#c5cbf3] bg-[#f0f2fd] p-4 dark:border-[#3a4070] dark:bg-[#23263a]">
      <p className="text-sm font-semibold">Try the demo account</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        A shared account with examples in every subject: compiled documents, an oral defence, a knowledge graph, an AI reading and a finished exam.
        Anyone can use it, so do not put anything private in it.
      </p>
      <p className="mt-2 break-all text-xs leading-5">Email: <span className="font-mono">{demo.email}</span><br />Password: <span className="font-mono">{demo.password}</span></p>
      <div aria-live="polite">{problem && <p role="alert" className="mt-2 text-xs text-destructive">{problem}</p>}</div>
      <button type="button" onClick={go} disabled={busy} className={`${buttonClass} mt-3`}>{busy ? "Opening the demo account…" : "Sign in to the demo account"}</button>
    </div>
  )
}

export function SignInForm() {
  const { status, reason, providers, configProblems } = useSession()
  const router = useRouter()
  const params = useSearchParams()
  const next = safeReturnPath(params.get("next"))
  const expired = params.get("expired") === "1" || reason === "expired"
  const confirmed = params.get("confirmed") === "1"
  const passwordChanged = params.get("reset") === "1"
  const passwordChangedPartly = params.get("reset") === "partial"
  const nextQuery = next === "/app" ? "" : `?next=${encodeURIComponent(next)}`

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

          {confirmed && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">Your email is confirmed. Sign in with your email and password.</p>}
          {passwordChanged && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">Your password was changed, and this account was signed out of every device. Sign in with the new password.</p>}
          {passwordChangedPartly && <p role="status" className="mt-3 rounded-lg bg-muted/60 p-3 text-xs leading-5">Your password was changed, but signing out your other devices did not work, so other devices may still be signed in. Sign in with the new password, and change it again from Settings if you do not trust them.</p>}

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
              {demoAccount && <DemoBox demo={demoAccount} provider={supabase} />}
              {demoAccount && <p className="mt-5 mb-2 text-xs font-medium text-muted-foreground">Or sign in with your own account</p>}
              <ProviderForm provider={supabase} onDone={() => undefined} />
              {supabase.account && (
                <p className="mt-3 flex flex-wrap justify-between gap-x-4 text-xs">
                  <Link href={`/reset-password${nextQuery}`} className="inline-flex min-h-11 items-center underline underline-offset-4">Forgot your password?</Link>
                  <Link href={`/sign-up${nextQuery}`} className="inline-flex min-h-11 items-center underline underline-offset-4">Create an account</Link>
                </p>
              )}
            </div>
          )}

          {status !== "loading" && development && (
            <div className={`${supabase ? "mt-6 " : "mt-4 "}rounded-xl border border-dashed border-[#d3a85e] bg-[#fbf3eb]/60 p-4 dark:bg-[#3e3328]/40`}>
              <p className="text-xs font-semibold uppercase tracking-[.12em] text-[#83592c] dark:text-[#e0bd91]">Development only</p>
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
