import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SignInForm } from "@/components/scribe/sign-in-form"
import { SessionProvider } from "@/components/scribe/session-provider"
import { parseConfig } from "@/lib/auth/config"
import { SignInError } from "@/lib/auth/types"
import { fakeProvider, futureSession, nav, resetNav } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return {
    useRouter: () => ({ replace: nav.replace, push: nav.push }),
    usePathname: () => nav.pathname,
    useSearchParams: () => new URLSearchParams(nav.search),
  }
})

const config = parseConfig({})
const renderForm = (providers: ReturnType<typeof fakeProvider>["provider"][]) =>
  render(<SessionProvider config={config} providers={providers}><SignInForm /></SessionProvider>)

describe("sign-in page", () => {
  beforeEach(() => resetNav("/sign-in"))

  it("says plainly that sign-in is not set up when no method is configured", async () => {
    renderForm([])
    expect((await screen.findByText(/sign-in is not set up/i)).textContent).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^sign in$/i })).toBeNull()
  })

  it("says plainly why an insecure address is not used", async () => {
    const insecure = parseConfig({ NEXT_PUBLIC_SCRIBE_API_URL: "http://api.example.test", NEXT_PUBLIC_SCRIBE_DEV_AUTH: "1" })
    render(<SessionProvider config={insecure} providers={[]}><SignInForm /></SessionProvider>)
    expect((await screen.findByText(/must be https/i)).textContent).toMatch(/unencrypted/)
    expect(screen.getByText(/sign-in is not set up/i)).toBeTruthy()
  })

  it("labels development sign-in as development only", async () => {
    renderForm([fakeProvider({ id: "development" }).provider])
    expect(await screen.findByText(/development only/i)).toBeTruthy()
    expect(screen.getByText(/not a real account/i)).toBeTruthy()
    expect(screen.getByLabelText(/email address/i)).toBeTruthy()
    expect(screen.queryByLabelText("Password")).toBeNull()
  })

  it("asks for a password only for the real sign-in, and has no development box without it", async () => {
    renderForm([fakeProvider({ id: "supabase" }).provider])
    expect(await screen.findByLabelText("Password")).toBeTruthy()
    expect(screen.queryByText(/development only/i)).toBeNull()
  })

  it("signs in and returns to the page asked for, once the path is checked", async () => {
    resetNav("/sign-in", "?next=%2Fapp%2Fsettings")
    const { provider, signIn } = fakeProvider({ id: "development" })
    renderForm([provider])
    fireEvent.change(await screen.findByLabelText(/email address/i), { target: { value: "ada@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/app/settings"))
    expect(signIn).toHaveBeenCalledOnce()
  })

  it.each(["%2F%2Fevil.test", "https%3A%2F%2Fevil.test", "%2F%5Cevil.test"])("ignores an unsafe return path %s", async (next) => {
    resetNav("/sign-in", `?next=${next}`)
    renderForm([fakeProvider({ id: "development" }).provider])
    fireEvent.change(await screen.findByLabelText(/email address/i), { target: { value: "ada@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/app"))
  })

  it("goes straight on when a session already exists", async () => {
    resetNav("/sign-in", "?next=%2Fapp%2Fdocuments")
    renderForm([fakeProvider({ session: futureSession() }).provider])
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/app/documents"))
  })

  it("tells an expired session why, and ties an email error to its field", async () => {
    resetNav("/sign-in", "?expired=1")
    renderForm([fakeProvider({ id: "development" }).provider])
    expect((await screen.findByText(/your session ended/i)).getAttribute("role")).toBe("status")
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }))
    const field = screen.getByLabelText(/email address/i)
    expect(field.getAttribute("aria-invalid")).toBe("true")
    const described = document.getElementById(field.getAttribute("aria-describedby")!)
    expect(described?.textContent).toMatch(/valid email/i)
  })

  it("shows a failed sign-in as an alert, without a password in it, and keeps the form", async () => {
    const { provider } = fakeProvider({ id: "supabase" })
    provider.signIn = vi.fn(async () => { throw new SignInError("invalid") })
    renderForm([provider])
    fireEvent.change(await screen.findByLabelText(/email address/i), { target: { value: "ada@example.test" } })
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "hunter2-secret" } })
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/not accepted/i)
    expect(document.body.textContent).not.toContain("hunter2-secret")
    expect((screen.getByLabelText(/email address/i) as HTMLInputElement).value).toBe("ada@example.test")
    expect((screen.getByRole("button", { name: /^sign in$/i }) as HTMLButtonElement).disabled).toBe(false)
  })
})
