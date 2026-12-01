import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { DocumentPage } from "@/components/scribe/document-page"
import { Problem } from "@/components/scribe/problem"
import { SettingsWorkspace } from "@/components/scribe/settings-workspace"
import { createApiClient } from "@/lib/api/client"
import { ApiError, errorFromResponse } from "@/lib/api/errors"
import { createDevProvider } from "@/lib/auth/dev-provider"
import { SignInError } from "@/lib/auth/types"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
beforeEach(() => resetNav("/app/document/x"))
afterEach(() => vi.useRealTimers())

type Env = ReturnType<typeof mountApp>
function Lazy({ get }: { get: () => string }) { return <DocumentPage id={get()} /> }
const openDoc = () => {
  let id = ""
  const m = mountApp(<Lazy get={() => id} />, { setup: (s) => { id = s.seed(USER, { title: "Projectile", words: "x = 1" }).id } })
  return { ...m, id: () => id }
}
const writes = (m: Env, method: string) => m.seen.filter((s) => s.method === method && /\/api\/v1\/documents\/0/.test(s.path))

describe("429 across the client: the wait in words, the action kept, nothing asked again by itself", () => {
  it("rename: says what was not done and the wait, keeps the typed title, and sends once", async () => {
    const m = openDoc()
    fireEvent.click(await screen.findByRole("button", { name: /Rename Projectile/ }))
    m.practice.limitNext(/PATCH/, "edit", 2)
    const input = await screen.findByLabelText("Title")
    fireEvent.change(input, { target: { value: "A better title" } })
    fireEvent.click(screen.getByRole("button", { name: "Save title" }))
    const said = await screen.findAllByText(/Rename did not happen\. Too many changes in a short time\. Wait 2 seconds, then try again\. Nothing was changed, and what you typed is kept\./)
    expect(said.length).toBeGreaterThan(0)
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("A better title")
    await new Promise((r) => setTimeout(r, 2300))
    expect(writes(m, "PATCH").length).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: "Save title" }))
    await screen.findByRole("heading", { name: "A better title", level: 2 })
    expect(writes(m, "PATCH").length).toBe(2)
  })

  it("adding words: keeps the words in the box and says the wait", async () => {
    const m = openDoc()
    const box = await screen.findByLabelText(/Add more words/)
    fireEvent.change(box, { target: { value: "and then it stops." } })
    m.practice.limitNext(/POST .*\/words/, "words", 3)
    fireEvent.click(screen.getByRole("button", { name: /Add words/ }))
    expect((await screen.findAllByText(/Add words did not happen\. Too many words added in a short time\. Wait 3 seconds/)).length).toBeGreaterThan(0)
    expect((screen.getByLabelText(/Add more words/) as HTMLTextAreaElement).value).toBe("and then it stops.")
  })

  it("compiling: says the wait, and says the words are kept exactly as given", async () => {
    const m = openDoc()
    const compile = await screen.findByRole("button", { name: /^Compile/ })
    m.practice.limitNext(/POST .*\/compile/, "compile", 4)
    fireEvent.click(compile)
    expect((await screen.findAllByText(/Too many requests to read or practise in a short time\. Wait 4 seconds, then try again/)).length).toBeGreaterThan(0)
    expect(document.body.textContent).toMatch(/Your words are kept exactly as given/)
    expect(m.seen.filter((s) => /\/compile$/.test(s.path)).length).toBe(1)
  })

  it("the display name in Settings: not saved, the wait, and the name is still in the box", async () => {
    const m = mountApp(<SettingsWorkspace />)
    const name = await screen.findByLabelText("Display name")
    fireEvent.change(name, { target: { value: "Ada Lovelace" } })
    // the stub has no PATCH /me: any answer would do, a 429 is what is asked for here
    m.stub.hooks.failNext.push({ match: /PATCH \/api\/v1\/me$/, status: 429, body: { code: "rate_limited", kind: "edit", retry_after: 6 }, headers: { "Retry-After": "6" } })
    fireEvent.click(screen.getByRole("button", { name: "Save name" }))
    expect(await screen.findByText(/Not saved\. Too many changes in a short time\. Wait 6 seconds, then try again\. Nothing was changed, and what you typed is kept\. Your changes are still here/)).toBeTruthy()
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("Ada Lovelace")
  })

  it("sign-in: says how long to wait, and keeps what was typed (the form is not cleared by an error)", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ code: "rate_limited", kind: "sign_in", retry_after: 30 }), { status: 429, headers: { "Content-Type": "application/problem+json", "Retry-After": "30" } })
    const api = createApiClient({ baseUrl: "http://localhost:9", getToken: () => null, fetchImpl: fetchImpl as unknown as typeof fetch })
    const provider = createDevProvider(api, null)
    const error = await provider.signIn({ email: "ada@example.test" }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SignInError)
    expect((error as SignInError).kind).toBe("rate_limited")
    expect((error as SignInError).message).toBe("Too many sign-in attempts in a short time. Wait 30 seconds, then try again. What you typed is kept.")
  })

  it("never retries by itself: a 429 is not retryable, and a client call that gets one asks once", async () => {
    const calls: string[] = []
    const fetchImpl = async (url: RequestInfo | URL) => { calls.push(String(url)); return new Response("{}", { status: 429, headers: { "Retry-After": "1", "Content-Type": "application/problem+json" } }) }
    const api = createApiClient({ baseUrl: "http://localhost:9", getToken: () => "t", fetchImpl: fetchImpl as unknown as typeof fetch })
    await expect(api.getMe()).rejects.toMatchObject({ kind: "rate_limited", retryAfter: 1, retryable: false })
    await new Promise((r) => setTimeout(r, 1300))
    expect(calls.length).toBe(1)
    expect(errorFromResponse(429, {}).retryable).toBe(false)
  })
})

describe("the Problem component", () => {
  it("counts the wait down for the eye, keeps Try again off until it is over, announces the end once, and never acts by itself", () => {
    vi.useFakeTimers()
    const retry = vi.fn()
    const error = new ApiError("rate_limited", 429, { rateKind: "data", retryAfter: 3 })
    render(<Problem error={error} onRetry={retry} />)
    const button = screen.getByRole("button", { name: /Try again \(in 3 seconds\)/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(screen.getByRole("alert").textContent).toMatch(/Too many downloads of your data in a short time\. Wait 3 seconds/)
    expect(document.querySelector("[data-countdown]")!.getAttribute("aria-hidden")).toBe("true") // not read out every second
    expect(screen.getByRole("status").textContent).toBe("")
    act(() => { vi.advanceTimersByTime(2000) })
    expect(document.querySelector("[data-countdown]")!.textContent).toBe("You can try again in 1 second.")
    expect((screen.getByRole("button", { name: /Try again \(in 1 second\)/ }) as HTMLButtonElement).disabled).toBe(true)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.getByRole("status").textContent).toBe("You can try again now.")
    const ready = screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement
    expect(ready.disabled).toBe(false)
    expect(retry).not.toHaveBeenCalled() // reaching zero does nothing
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(retry).not.toHaveBeenCalled()
    fireEvent.click(ready)
    expect(retry).toHaveBeenCalledTimes(1)
    expect(ready.className).toMatch(/min-h-11/)
  })

  it("does not pretend to know the wait when the server did not say", () => {
    render(<Problem error={new ApiError("rate_limited", 429, { rateKind: "export" })} onRetry={() => undefined} />)
    expect(screen.getByRole("alert").textContent).toMatch(/Wait a little while, then try again/)
    expect(document.querySelector("[data-countdown]")).toBeNull()
    expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("says other errors in their own words, with no countdown", () => {
    render(<Problem error={new ApiError("export_failed", 500)} />)
    expect(screen.getByRole("alert").textContent).toBe("The file could not be made. Nothing was stored.")
    expect(document.querySelector("[data-countdown]")).toBeNull()
  })
})
