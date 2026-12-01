import { StrictMode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SignUpForm } from "@/components/scribe/sign-up-form"
import { SignUpConfirm } from "@/components/scribe/sign-up-confirm"
import { ResetPasswordRequest } from "@/components/scribe/reset-password-request"
import { ResetPasswordNew } from "@/components/scribe/reset-password-new"
import { SignInForm } from "@/components/scribe/sign-in-form"
import { SessionProvider } from "@/components/scribe/session-provider"
import { AccountError, type AccountActions } from "@/lib/auth/account"
import { parseConfig } from "@/lib/auth/config"
import type { AuthProvider } from "@/lib/auth/types"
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
let codeCounter = 0
const freshCode = () => `code-${Date.now()}-${++codeCounter}-abcdef`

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
  const signOut = vi.fn(async () => undefined)
  const provider: AuthProvider = {
    id: "supabase", label: "Email and password", needsPassword: true, account,
    signIn: vi.fn(), restore: async () => null, getAccessToken: async () => null, signOut,
  }
  return { account, provider, signOut }
}

const config = parseConfig({})
const wrap = (ui: React.ReactElement, providers: AuthProvider[], strict = false) => {
  const tree = <SessionProvider config={config} providers={providers}>{ui}</SessionProvider>
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree)
}
const deferred = <T,>() => {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const typeIn = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const fillSignUp = (email = "ada@example.test", password = PW) => {
  typeIn(/email address/i, email)
  typeIn("Password", password)
}
const submit = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }))

beforeEach(() => resetNav("/sign-up"))
afterEach(() => vi.restoreAllMocks())

describe("sign-up page", () => {
  it("says plainly that accounts are not set up when Supabase is absent", async () => {
    wrap(<SignUpForm />, [])
    expect((await screen.findByText(/creating an account is not set up/i)).textContent).toBeTruthy()
    expect(screen.queryByLabelText(/email address/i)).toBeNull()
  })

  it("does not offer sign-up with development sign-in alone", async () => {
    const dev: AuthProvider = { ...fakeAccount().provider, id: "development", account: undefined }
    wrap(<SignUpForm />, [dev])
    expect(await screen.findByText(/is not set up/i)).toBeTruthy()
  })

  it("has labelled, autocompleted fields, a visible minimum, show and hide, an age notice, and no age field", async () => {
    wrap(<SignUpForm />, [fakeAccount().provider])
    const email = await screen.findByLabelText(/email address/i)
    expect(email.getAttribute("autocomplete")).toBe("email")
    const pw = screen.getByLabelText("Password") as HTMLInputElement
    expect(pw.getAttribute("autocomplete")).toBe("new-password")
    expect(pw.type).toBe("password")
    expect(document.getElementById(pw.getAttribute("aria-describedby")!)?.textContent).toMatch(/at least 8 characters/i)
    const toggle = screen.getByRole("checkbox", { name: /show password/i }) as HTMLInputElement
    expect(toggle.checked).toBe(false)
    fireEvent.click(toggle)
    expect(pw.type).toBe("text")
    expect(toggle.checked).toBe(true)
    expect(screen.getByText(/not yet for students under 18 unless their school/i)).toBeTruthy()
    expect(screen.getByText(/does not ask your age/i)).toBeTruthy()
    expect(screen.queryByLabelText(/age|birth|date/i)).toBeNull()
    expect(screen.queryByLabelText(/terms|agree/i)).toBeNull()
    expect(screen.queryByLabelText(/confirm|repeat|again/i)).toBeNull() // no redundant entry or puzzle (3.3.7, 3.3.8)
  })

  it("allows pasting into the password field", async () => {
    wrap(<SignUpForm />, [fakeAccount().provider])
    const pw = await screen.findByLabelText("Password")
    const event = new Event("paste", { bubbles: true, cancelable: true })
    pw.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it("ties a short password and a bad email to their fields, moves focus, and sends nothing", async () => {
    const { provider, account } = fakeAccount()
    wrap(<SignUpForm />, [provider])
    await screen.findByLabelText(/email address/i)
    typeIn(/email address/i, "not-an-email")
    typeIn("Password", "short")
    submit(/create account/i)
    const email = screen.getByLabelText(/email address/i)
    expect(email.getAttribute("aria-invalid")).toBe("true")
    expect(document.getElementById(email.getAttribute("aria-describedby")!)?.textContent).toMatch(/valid email/i)
    await waitFor(() => expect(document.activeElement).toBe(email))
    typeIn(/email address/i, "ada@example.test")
    submit(/create account/i)
    const pw = screen.getByLabelText("Password")
    expect(pw.getAttribute("aria-invalid")).toBe("true")
    expect(document.getElementById(pw.getAttribute("aria-describedby")!.split(" ")[1])?.textContent).toMatch(/at least 8 characters.*5/i)
    await waitFor(() => expect(document.activeElement).toBe(pw))
    expect(account.signUp).not.toHaveBeenCalled()
  })

  it("sends one request on a double submit and returns to a usable button after", async () => {
    const d = deferred<void>()
    const { provider, account } = fakeAccount({ signUp: vi.fn(() => d.promise) })
    wrap(<SignUpForm />, [provider])
    await screen.findByLabelText(/email address/i)
    fillSignUp()
    const form = screen.getByRole("form", { name: /create an account/i })
    fireEvent.submit(form)
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(account.signUp).toHaveBeenCalledTimes(1)
    expect((screen.getByRole("button", { name: /creating/i }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => d.resolve())
    expect((await screen.findByRole("heading", { name: /check your email/i })).textContent).toBeTruthy()
    expect(account.signUp).toHaveBeenCalledTimes(1)
  })

  it("asks for the callback on our own origin with a checked return path, and never a hostile one", async () => {
    resetNav("/sign-up", "?next=%2F%2Fevil.test%2Fapp")
    const hostile = fakeAccount()
    wrap(<SignUpForm />, [hostile.provider])
    await screen.findByLabelText(/email address/i)
    fillSignUp()
    submit(/create account/i)
    await screen.findByRole("heading", { name: /check your email/i })
    expect(hostile.account.signUp).toHaveBeenCalledWith("ada@example.test", PW, `${window.location.origin}/sign-up/confirm`)
  })

  it("keeps a safe return path through the email", async () => {
    resetNav("/sign-up", "?next=%2Fapp%2Fdocuments")
    const ok = fakeAccount()
    wrap(<SignUpForm />, [ok.provider])
    await screen.findByLabelText(/email address/i)
    fillSignUp()
    submit(/create account/i)
    await screen.findByRole("heading", { name: /check your email/i })
    expect(vi.mocked(ok.account.signUp).mock.calls[0][2]).toBe(`${window.location.origin}/sign-up/confirm?next=%2Fapp%2Fdocuments`)
  })

  it("shows the same state for any address, and never shows the password", async () => {
    const texts: string[] = []
    for (const address of ["new@example.test", "taken@example.test"]) {
      const { provider } = fakeAccount()
      const view = wrap(<SignUpForm />, [provider])
      await screen.findByLabelText(/email address/i)
      fillSignUp(address)
      submit(/create account/i)
      await screen.findByRole("heading", { name: /check your email/i })
      texts.push(document.body.textContent!.replaceAll(address, "ADDRESS"))
      expect(document.body.textContent).not.toContain(PW)
      view.unmount()
    }
    expect(texts[0]).toBe(texts[1])
    expect(texts[0]).toMatch(/if .* can be used for a new account/i)
  })

  it.each([
    ["weak_password", /not accepted/i, "field"],
    ["rate_limited", /too many attempts/i, "alert"],
    ["signups_disabled", /cannot be created/i, "alert"],
    ["network", /could not be reached/i, "alert"],
    ["unavailable", /not available right now/i, "alert"],
  ] as const)("says %s in words and keeps what was typed", async (kind, words, where) => {
    const { provider } = fakeAccount({ signUp: vi.fn(async () => { throw new AccountError(kind) }) })
    wrap(<SignUpForm />, [provider])
    await screen.findByLabelText(/email address/i)
    fillSignUp()
    submit(/create account/i)
    if (where === "alert") expect((await screen.findByRole("alert")).textContent).toMatch(words)
    else {
      const pw = screen.getByLabelText("Password")
      await waitFor(() => expect(pw.getAttribute("aria-invalid")).toBe("true"))
      expect(document.getElementById(pw.getAttribute("aria-describedby")!.split(" ")[1])?.textContent).toMatch(words)
      await waitFor(() => expect(document.activeElement).toBe(pw))
    }
    expect((screen.getByLabelText(/email address/i) as HTMLInputElement).value).toBe("ada@example.test")
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe(PW)
    expect((screen.getByRole("button", { name: /create account/i }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("does not update after it is gone", async () => {
    const d = deferred<void>()
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { provider } = fakeAccount({ signUp: vi.fn(() => d.promise) })
    const view = wrap(<SignUpForm />, [provider])
    await screen.findByLabelText(/email address/i)
    fillSignUp()
    submit(/create account/i)
    view.unmount()
    await act(async () => d.resolve())
    expect(err).not.toHaveBeenCalled()
  })

  describe("sending it again", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] }))
    const flush = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve() })

    it("makes the person wait, counts down, then sends once, and waits again", async () => {
      const { provider, account } = fakeAccount()
      wrap(<SignUpForm />, [provider])
      await flush()
      fillSignUp()
      submit(/create account/i)
      await flush()
      const again = screen.getByRole("button", { name: /send again in 60 s/i }) as HTMLButtonElement
      expect(again.disabled).toBe(true)
      fireEvent.click(again)
      expect(account.resendConfirmation).not.toHaveBeenCalled()
      await act(async () => { vi.advanceTimersByTime(30_000) })
      expect(screen.getByRole("button", { name: /send again in 30 s/i })).toBeTruthy()
      await act(async () => { vi.advanceTimersByTime(30_000) })
      const ready = screen.getByRole("button", { name: /send the message again/i })
      fireEvent.click(ready)
      fireEvent.click(ready)
      await flush()
      expect(account.resendConfirmation).toHaveBeenCalledTimes(1)
      expect(account.resendConfirmation).toHaveBeenCalledWith("ada@example.test", `${window.location.origin}/sign-up/confirm`)
      expect(screen.getByText(/if that address can be used, another message/i)).toBeTruthy()
      expect(screen.getByRole("button", { name: /send again in 60 s/i })).toBeTruthy()
    })

    it("explains a rate limit on resend in words and does not hide the wait", async () => {
      const { provider } = fakeAccount({ resendConfirmation: vi.fn(async () => { throw new AccountError("rate_limited") }) })
      wrap(<SignUpForm />, [provider])
      await flush()
      fillSignUp()
      submit(/create account/i)
      await flush()
      await act(async () => { vi.advanceTimersByTime(60_000) })
      fireEvent.click(screen.getByRole("button", { name: /send the message again/i }))
      await flush()
      expect(screen.getByRole("alert").textContent).toMatch(/too many attempts/i)
    })
  })
})

describe("confirmation link page", () => {
  const open = (search: string, hash = "") => {
    resetNav("/sign-up/confirm", search)
    window.history.replaceState(null, "", `/sign-up/confirm${search}${hash}`)
  }

  it("exchanges the code once even when effects run twice, removes it from the address, ends the link's session, and asks to sign in", async () => {
    const code = freshCode()
    open(`?code=${code}&next=%2Fapp%2Fdocuments`)
    const { provider, account, signOut } = fakeAccount()
    const historyBefore = window.history.length
    wrap(<SignUpConfirm />, [provider], true)
    expect((await screen.findByRole("heading", { name: /your email is confirmed/i })).textContent).toBeTruthy()
    expect(account.completeLink).toHaveBeenCalledTimes(1)
    expect(account.completeLink).toHaveBeenCalledWith(code, expect.stringMatching(/^(confirm|recovery)$/))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe("?next=%2Fapp%2Fdocuments")
    expect(window.location.href).not.toContain(code)
    expect(window.history.length).toBe(historyBefore)
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/sign-in?confirmed=1&next=%2Fapp%2Fdocuments")
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: /your email is confirmed/i })))
  })

  it("ignores a hostile return path in the link", async () => {
    open(`?code=${freshCode()}&next=https%3A%2F%2Fevil.test`)
    wrap(<SignUpConfirm />, [fakeAccount().provider])
    expect((await screen.findByRole("link", { name: "Sign in" })).getAttribute("href")).toBe("/sign-in?confirmed=1")
  })

  it("says an expired or used link is expired, and removes failure text and tokens from the address", async () => {
    open("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&access_token=eyJ.a.b")
    const { provider, account } = fakeAccount()
    wrap(<SignUpConfirm />, [provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
    expect(account.completeLink).not.toHaveBeenCalled()
    expect(window.location.hash).toBe("")
    expect(window.location.href).not.toMatch(/eyJ|error_description/)
  })

  it("says a used code is used", async () => {
    open(`?code=${freshCode()}`)
    const { provider, signOut } = fakeAccount({ completeLink: vi.fn(async () => { throw new AccountError("link_expired") }) })
    wrap(<SignUpConfirm />, [provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
    expect(screen.getByRole("link", { name: /create an account/i }).getAttribute("href")).toBe("/sign-up")
    expect(signOut).not.toHaveBeenCalled()
  })

  it("does not read a malformed code or a token in the hash as a link", async () => {
    open("?code=%3Cscript%3E", "#access_token=eyJ.a.b&type=signup")
    const { provider, account } = fakeAccount()
    wrap(<SignUpConfirm />, [provider])
    await screen.findByRole("alert")
    expect(account.completeLink).not.toHaveBeenCalled()
  })

  it("with no code at all says the page needs the link from the email", async () => {
    open("")
    wrap(<SignUpConfirm />, [fakeAccount().provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/needs the link from your email/i)
  })

  it("says it is not set up without Supabase", async () => {
    open(`?code=${freshCode()}`)
    wrap(<SignUpConfirm />, [])
    expect(await screen.findByText(/email confirmation is not set up/i)).toBeTruthy()
  })
})

describe("reset request page", () => {
  beforeEach(() => resetNav("/reset-password"))

  it("says plainly when it is not set up", async () => {
    wrap(<ResetPasswordRequest />, [])
    expect(await screen.findByText(/password reset is not set up/i)).toBeTruthy()
  })

  it("rejects a bad address in its field, then gives the same answer for any good one", async () => {
    const answers: string[] = []
    const { provider, account } = fakeAccount()
    wrap(<ResetPasswordRequest />, [provider])
    const field = await screen.findByLabelText(/email address/i)
    expect(field.getAttribute("autocomplete")).toBe("email")
    typeIn(/email address/i, "nope")
    submit(/send the link/i)
    expect(field.getAttribute("aria-invalid")).toBe("true")
    await waitFor(() => expect(document.activeElement).toBe(field))
    expect(account.requestPasswordReset).not.toHaveBeenCalled()
    typeIn(/email address/i, "known@example.test")
    submit(/send the link/i)
    await screen.findByRole("heading", { name: /check your email/i })
    answers.push(document.body.textContent!.replaceAll("known@example.test", "ADDRESS"))
    expect(account.requestPasswordReset).toHaveBeenCalledWith("known@example.test", `${window.location.origin}/reset-password/new`)
    document.body.innerHTML = ""
    const other = fakeAccount()
    wrap(<ResetPasswordRequest />, [other.provider])
    await screen.findByLabelText(/email address/i)
    typeIn(/email address/i, "stranger@example.test")
    submit(/send the link/i)
    await screen.findByRole("heading", { name: /check your email/i })
    answers.push(document.body.textContent!.replaceAll("stranger@example.test", "ADDRESS"))
    expect(answers[0]).toBe(answers[1])
    expect(answers[0]).toMatch(/if .* has an account/i)
  })

  it("sends one request on a double submit", async () => {
    const d = deferred<void>()
    const { provider, account } = fakeAccount({ requestPasswordReset: vi.fn(() => d.promise) })
    wrap(<ResetPasswordRequest />, [provider])
    await screen.findByLabelText(/email address/i)
    typeIn(/email address/i, "a@example.test")
    const form = screen.getByRole("form", { name: /reset your password/i })
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(account.requestPasswordReset).toHaveBeenCalledTimes(1)
    await act(async () => d.resolve())
  })

  it("keeps a safe return path and drops a hostile one in the link it asks for", async () => {
    resetNav("/reset-password", "?next=%2Fapp%2Fsettings")
    const a = fakeAccount()
    wrap(<ResetPasswordRequest />, [a.provider])
    await screen.findByLabelText(/email address/i)
    typeIn(/email address/i, "a@example.test")
    submit(/send the link/i)
    await screen.findByRole("heading", { name: /check your email/i })
    expect(vi.mocked(a.account.requestPasswordReset).mock.calls[0][1]).toBe(`${window.location.origin}/reset-password/new?next=%2Fapp%2Fsettings`)
    document.body.innerHTML = ""
    resetNav("/reset-password", "?next=%5C%5Cevil.test")
    const b = fakeAccount()
    wrap(<ResetPasswordRequest />, [b.provider])
    await screen.findByLabelText(/email address/i)
    typeIn(/email address/i, "a@example.test")
    submit(/send the link/i)
    await screen.findByRole("heading", { name: /check your email/i })
    expect(vi.mocked(b.account.requestPasswordReset).mock.calls[0][1]).toBe(`${window.location.origin}/reset-password/new`)
  })

  it("says a rate limit and a network failure in words and keeps the address", async () => {
    for (const [kind, words] of [["rate_limited", /too many attempts/i], ["network", /could not be reached/i]] as const) {
      document.body.innerHTML = ""
      wrap(<ResetPasswordRequest />, [fakeAccount({ requestPasswordReset: vi.fn(async () => { throw new AccountError(kind) }) }).provider])
      await screen.findByLabelText(/email address/i)
      typeIn(/email address/i, "a@example.test")
      submit(/send the link/i)
      expect((await screen.findByRole("alert")).textContent).toMatch(words)
      expect((screen.getByLabelText(/email address/i) as HTMLInputElement).value).toBe("a@example.test")
    }
  })
})

describe("new password page", () => {
  const open = (search: string, hash = "") => {
    resetNav("/reset-password/new", search)
    window.history.replaceState(null, "", `/reset-password/new${search}${hash}`)
  }

  it("exchanges the code once, scrubs the address, then sets the password, ends the session and sends the person to sign in", async () => {
    const code = freshCode()
    open(`?code=${code}`)
    const { provider, account, signOut } = fakeAccount()
    wrap(<ResetPasswordNew />, [provider], true)
    const field = await screen.findByLabelText("New password")
    expect(field.getAttribute("autocomplete")).toBe("new-password")
    expect(account.completeLink).toHaveBeenCalledTimes(1)
    expect(window.location.href).not.toContain(code)
    typeIn("New password", PW)
    const form = screen.getByRole("form", { name: /choose a new password/i })
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?reset=1"))
    expect(account.updatePassword).toHaveBeenCalledTimes(1)
    expect(account.updatePassword).toHaveBeenCalledWith(PW)
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain(PW)
  })

  it("only returns to a checked path", async () => {
    open(`?code=${freshCode()}&next=%2Fapp%2Fexam`)
    wrap(<ResetPasswordNew />, [fakeAccount().provider])
    await screen.findByLabelText("New password"); typeIn("New password", PW)
    submit(/save the new password/i)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?reset=1&next=%2Fapp%2Fexam"))
  })

  it("drops a hostile return path", async () => {
    open(`?code=${freshCode()}&next=%2F%2Fevil.test`)
    wrap(<ResetPasswordNew />, [fakeAccount().provider])
    await screen.findByLabelText("New password"); typeIn("New password", PW)
    submit(/save the new password/i)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?reset=1"))
  })

  it("needs a recovery session: with neither a code nor a session it says the link has expired", async () => {
    open("")
    wrap(<ResetPasswordNew />, [fakeAccount().provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
    expect(screen.getByRole("link", { name: /ask for a new link/i }).getAttribute("href")).toBe("/reset-password")
    expect(screen.queryByLabelText("New password")).toBeNull()
  })

  it("accepts a session the link already made, after a reload with the code gone", async () => {
    open("")
    wrap(<ResetPasswordNew />, [fakeAccount({ hasRecoverySession: vi.fn(async () => true) }).provider])
    expect(await screen.findByLabelText("New password")).toBeTruthy()
  })

  it("says an expired or used code is expired", async () => {
    open(`?code=${freshCode()}`)
    wrap(<ResetPasswordNew />, [fakeAccount({ completeLink: vi.fn(async () => { throw new AccountError("link_expired") }) }).provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
  })

  it("says an expired link from the address (error in the hash) and removes it", async () => {
    open("", "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid")
    wrap(<ResetPasswordNew />, [fakeAccount().provider])
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
    expect(window.location.hash).toBe("")
  })

  it("moves to the expired state when the recovery session ran out before saving, and does not sign in", async () => {
    open(`?code=${freshCode()}`)
    const { provider } = fakeAccount({ updatePassword: vi.fn(async () => { throw new AccountError("session_missing") }) })
    wrap(<ResetPasswordNew />, [provider])
    await screen.findByLabelText("New password"); typeIn("New password", PW)
    submit(/save the new password/i)
    expect((await screen.findByRole("alert")).textContent).toMatch(/expired or was already used/i)
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it("rejects a short password in its field, and a weak one from the service in the same place", async () => {
    open(`?code=${freshCode()}`)
    const { provider, account } = fakeAccount({ updatePassword: vi.fn(async () => { throw new AccountError("weak_password") }) })
    wrap(<ResetPasswordNew />, [provider])
    const field = await screen.findByLabelText("New password")
    typeIn("New password", "abc")
    submit(/save the new password/i)
    expect(field.getAttribute("aria-invalid")).toBe("true")
    expect(account.updatePassword).not.toHaveBeenCalled()
    typeIn("New password", "password")
    submit(/save the new password/i)
    await waitFor(() => expect(document.getElementById(field.getAttribute("aria-describedby")!.split(" ")[1])?.textContent).toMatch(/not accepted/i))
    expect(nav.replace).not.toHaveBeenCalled()
  })

  it("leaves no code, token or password in storage, history or the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const code = freshCode()
    open(`?code=${code}`, "#access_token=eyJ.a.b")
    wrap(<ResetPasswordNew />, [fakeAccount().provider], true)
    await screen.findByLabelText("New password"); typeIn("New password", PW)
    submit(/save the new password/i)
    await waitFor(() => expect(nav.replace).toHaveBeenCalled())
    const stored = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage })
    for (const secret of [code, PW, "eyJ.a.b"]) {
      expect(stored).not.toContain(secret)
      expect(window.location.href).not.toContain(secret)
      expect(JSON.stringify(window.history.state)).not.toContain(secret)
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(secret)
    }
  })
})

describe("sign-in page links and notices", () => {
  beforeEach(() => resetNav("/sign-in"))

  it("offers sign-up and reset only when accounts can be made, and keeps a safe return path", async () => {
    resetNav("/sign-in", "?next=%2Fapp%2Fdocuments")
    wrap(<SignInForm />, [fakeAccount().provider])
    expect((await screen.findByRole("link", { name: /create an account/i })).getAttribute("href")).toBe("/sign-up?next=%2Fapp%2Fdocuments")
    expect(screen.getByRole("link", { name: /forgot your password/i }).getAttribute("href")).toBe("/reset-password?next=%2Fapp%2Fdocuments")
  })

  it("does not offer them with development sign-in alone", async () => {
    const dev: AuthProvider = { ...fakeAccount().provider, id: "development", needsPassword: false, account: undefined }
    wrap(<SignInForm />, [dev])
    await screen.findByText(/development only/i)
    expect(screen.queryByRole("link", { name: /create an account/i })).toBeNull()
  })

  it("says a password was changed or an email confirmed, only for exactly 1", async () => {
    resetNav("/sign-in", "?reset=1")
    wrap(<SignInForm />, [fakeAccount().provider])
    expect((await screen.findByText(/your password was changed/i)).getAttribute("role")).toBe("status")
    document.body.innerHTML = ""
    resetNav("/sign-in", "?confirmed=1")
    wrap(<SignInForm />, [fakeAccount().provider])
    expect(await screen.findByText(/your email is confirmed/i)).toBeTruthy()
    document.body.innerHTML = ""
    resetNav("/sign-in", "?confirmed=%3Cb%3E")
    wrap(<SignInForm />, [fakeAccount().provider])
    await screen.findByLabelText(/email address/i)
    expect(screen.queryByText(/your email is confirmed/i)).toBeNull()
  })
})
