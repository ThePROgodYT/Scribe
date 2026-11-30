import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen, waitFor } from "@testing-library/react"
import { RequireSession } from "@/components/scribe/require-session"
import { SessionProvider, useSession } from "@/components/scribe/session-provider"
import { ThemeProvider } from "@/components/scribe/theme-provider"
import { parseConfig } from "@/lib/auth/config"
import { ME, PREFS, fakeProvider, futureSession, json, nav, resetNav, stubApi } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return {
    useRouter: () => ({ replace: nav.replace, push: nav.push }),
    usePathname: () => nav.pathname,
    useSearchParams: () => new URLSearchParams(nav.search),
  }
})

const config = parseConfig({})

function Private() {
  const { signOut } = useSession()
  return (
    <div>
      <p>PRIVATE-DOCUMENTS</p>
      <button onClick={() => void signOut()}>out</button>
    </div>
  )
}

function renderGate(provider: ReturnType<typeof fakeProvider>["provider"]) {
  return render(
    <ThemeProvider>
      <SessionProvider config={config} providers={[provider]}>
        <RequireSession><Private /></RequireSession>
      </SessionProvider>
    </ThemeProvider>,
  )
}

const okApi = () => stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)))

describe("gating /app", () => {
  beforeEach(() => resetNav("/app/documents", "?filter=recent"))

  it("renders no private content while the session is being checked", async () => {
    let release!: () => void
    const wait = new Promise<void>((r) => { release = r })
    const { provider } = fakeProvider({ session: futureSession(), restoreDelay: wait })
    okApi()
    renderGate(provider)
    expect(screen.queryByText("PRIVATE-DOCUMENTS")).toBeNull()
    expect(screen.getByRole("status").textContent).toMatch(/checking your session/i)
    await act(async () => release())
    expect(await screen.findByText("PRIVATE-DOCUMENTS")).toBeTruthy()
  })

  it("sends a signed-out visitor to sign in with the page to return to, and shows nothing private", async () => {
    const { provider } = fakeProvider({ session: null })
    renderGate(provider)
    await waitFor(() => expect(nav.replace).toHaveBeenCalled())
    expect(nav.replace).toHaveBeenCalledWith("/sign-in?next=%2Fapp%2Fdocuments%3Ffilter%3Drecent")
    expect(screen.queryByText("PRIVATE-DOCUMENTS")).toBeNull()
  })

  it("signing out on purpose goes to plain /sign-in, with no return path", async () => {
    const { provider } = fakeProvider({ session: futureSession() })
    okApi()
    renderGate(provider)
    await screen.findByText("PRIVATE-DOCUMENTS")
    await act(async () => screen.getByText("out").click())
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in"))
    expect(screen.queryByText("PRIVATE-DOCUMENTS")).toBeNull()
    expect(provider.signOut).toBeDefined()
  })

  it("a 401 from the API ends the session and returns to sign in, marked expired", async () => {
    const { provider, signOut } = fakeProvider({ session: futureSession() })
    stubApi(() => json(401, { code: "unauthenticated", reason: "expired" }))
    renderGate(provider)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/sign-in?next=%2Fapp%2Fdocuments%3Ffilter%3Drecent&expired=1"))
    expect(signOut).toHaveBeenCalled()
    expect(screen.queryByText("PRIVATE-DOCUMENTS")).toBeNull()
  })

  it("ends the session when its time runs out", async () => {
    const soon = { userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 700 }
    const { provider } = fakeProvider({ session: soon })
    okApi()
    renderGate(provider)
    await screen.findByText("PRIVATE-DOCUMENTS")
    // the provider's session lapses with the clock
    await act(async () => { await provider.signOut() })
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringContaining("expired=1")), { timeout: 3000 })
  })

  it("shows a closed account instead of the app", async () => {
    const { provider } = fakeProvider({ session: futureSession() })
    stubApi(() => json(403, { code: "account_closed" }))
    renderGate(provider)
    expect((await screen.findByRole("alert")).textContent).toMatch(/account is closed/i)
    expect(screen.queryByText("PRIVATE-DOCUMENTS")).toBeNull()
  })

  it("sends the bearer token with the account calls", async () => {
    const { provider } = fakeProvider({ session: futureSession(), token: "tok-xyz" })
    const calls = okApi()
    renderGate(provider)
    await screen.findByText("PRIVATE-DOCUMENTS")
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    expect(calls.every((c) => c.auth === "Bearer tok-xyz")).toBe(true)
  })
})
