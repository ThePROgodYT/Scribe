import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SignUpConfirm } from "@/components/scribe/sign-up-confirm"
import { ResetPasswordNew } from "@/components/scribe/reset-password-new"
import { SignInForm } from "@/components/scribe/sign-in-form"
import { SessionProvider } from "@/components/scribe/session-provider"
import type { AccountActions } from "@/lib/auth/account"
import { parseConfig } from "@/lib/auth/config"
import type { AuthProvider } from "@/lib/auth/types"
import { getDraft, setDraft } from "@/lib/draft-store"
import { nav, resetNav } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return {
    useRouter: () => ({ replace: nav.replace, push: nav.push }),
    usePathname: () => nav.pathname,
    useSearchParams: () => new URLSearchParams(nav.search),
  }
})

const PW = "correct horse battery"
let n = 0
const freshCode = () => `rcode-${Date.now()}-${++n}-abcdef`

function fakeAccount(overrides: Partial<AccountActions> = {}) {
  const account = {
    signUp: vi.fn(async () => undefined),
    resendConfirmation: vi.fn(async () => undefined),
    requestPasswordReset: vi.fn(async () => undefined),
    completeLink: vi.fn(async () => ({ replaced: false })),
    hasRecoverySession: vi.fn(async () => false),
    updatePassword: vi.fn(async () => ({ everywhere: true })),
    ...overrides,
  } satisfies AccountActions
  const provider: AuthProvider = {
    id: "supabase", label: "Email and password", needsPassword: true, account,
    signIn: vi.fn(), restore: async () => null, getAccessToken: async () => null, signOut: vi.fn(async () => undefined),
  }
  return { account, provider }
}
const config = parseConfig({})
const wrap = (ui: React.ReactElement, providers: AuthProvider[]) => render(<SessionProvider config={config} providers={providers}>{ui}</SessionProvider>)
const open = (path: string, search: string) => {
  resetNav(path, search)
  window.history.replaceState(null, "", `${path}${search}`)
}
const typePw = () => fireEvent.change(screen.getByLabelText("New password"), { target: { value: PW } })
const save = () => fireEvent.click(screen.getByRole("button", { name: /save the new password/i }))

beforeEach(() => resetNav("/reset-password/new"))
afterEach(() => vi.restoreAllMocks())

describe("reset flow: takeover, every device, account swap", () => {
  it("gives an ordinary signed-in session no way to set a password: it is sent to ask for an email link", async () => {
    open("/reset-password/new", "")
    const { provider, account } = fakeAccount()
    wrap(<ResetPasswordNew />, [provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/needs the link from your email/i)
    expect(screen.queryByLabelText("New password")).toBeNull()
    expect(screen.getByRole("link", { name: /ask for a new link/i }).getAttribute("href")).toBe("/reset-password")
    expect(account.updatePassword).not.toHaveBeenCalled()
  })

  it("says other devices are signed out, before and after saving", async () => {
    open("/reset-password/new", `?code=${freshCode()}`)
    wrap(<ResetPasswordNew />, [fakeAccount().provider])
    await screen.findByLabelText("New password")
    expect(screen.getByText(/every other device.*signed out/i)).toBeTruthy()
    typePw()
    save()
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?reset=1"))
  })

  it("says plainly when other devices may still be signed in", async () => {
    open("/reset-password/new", `?code=${freshCode()}`)
    wrap(<ResetPasswordNew />, [fakeAccount({ updatePassword: vi.fn(async () => ({ everywhere: false })) }).provider])
    await screen.findByLabelText("New password")
    typePw()
    save()
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?reset=partial"))
  })

  it("shows both outcomes on the sign-in page in words", async () => {
    resetNav("/sign-in", "?reset=1")
    wrap(<SignInForm />, [fakeAccount().provider])
    expect((await screen.findByText(/signed out of every device/i)).getAttribute("role")).toBe("status")
    document.body.innerHTML = ""
    resetNav("/sign-in", "?reset=partial")
    wrap(<SignInForm />, [fakeAccount().provider])
    expect((await screen.findByText(/other devices may still be signed in/i)).getAttribute("role")).toBe("status")
  })

  it("tells the provider whether the link is a recovery or a confirmation", async () => {
    open("/reset-password/new", `?code=${freshCode()}`)
    const r = fakeAccount()
    wrap(<ResetPasswordNew />, [r.provider])
    await screen.findByLabelText("New password")
    expect(r.account.completeLink).toHaveBeenCalledWith(expect.any(String), "recovery")
    document.body.innerHTML = ""
    open("/sign-up/confirm", `?code=${freshCode()}`)
    const c = fakeAccount()
    wrap(<SignUpConfirm />, [c.provider])
    await screen.findByRole("heading", { name: /your email is confirmed/i })
    expect(c.account.completeLink).toHaveBeenCalledWith(expect.any(String), "confirm")
  })

  it("says when an old session was ended first, names no account, and clears drafts", async () => {
    open("/sign-up/confirm", `?code=${freshCode()}`)
    setDraft("old-user:slot", { a: 1 })
    wrap(<SignUpConfirm />, [fakeAccount({ completeLink: vi.fn(async () => ({ replaced: true })) }).provider])
    await screen.findByRole("heading", { name: /your email is confirmed/i })
    expect(screen.getByText(/signed in to another account.*ended first/i)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/@/)
    expect(getDraft("old-user:slot")).toEqual({})
  })

  it("ends a session the page already knows about before exchanging the link", async () => {
    open("/reset-password/new", `?code=${freshCode()}`)
    const order: string[] = []
    const { provider, account } = fakeAccount({ completeLink: vi.fn(async () => { order.push("exchange"); return { replaced: false } }), hasRecoverySession: vi.fn(async () => true) })
    provider.restore = async () => ({ userId: "old", email: "old@example.test", expiresAt: Date.now() + 3_600_000 })
    provider.signOut = vi.fn(async () => { order.push("signout") })
    wrap(<ResetPasswordNew />, [provider])
    await screen.findByLabelText("New password")
    expect(order).toEqual(["signout", "exchange"])
    expect(account.completeLink).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/signed in to another account.*ended first/i)).toBeTruthy()
    expect(document.body.textContent).not.toContain("old@example.test")
  })
})
