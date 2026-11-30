import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import { RequireSession } from "@/components/scribe/require-session"
import { SessionProvider, useSession } from "@/components/scribe/session-provider"
import { SettingsWorkspace } from "@/components/scribe/settings-workspace"
import { ThemeProvider } from "@/components/scribe/theme-provider"
import { parseConfig } from "@/lib/auth/config"
import type { AuthProvider, AuthSession } from "@/lib/auth/types"
import { ME, PREFS, json, resetNav, stubApi } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})

type Probe = ReturnType<typeof useSession>
let probe: Probe
function Probe() {
  probe = useSession()
  return <p data-testid="status">{probe.status}</p>
}

/** A provider whose token, session and restore() the test controls. */
function controlled(first: AuthSession | null) {
  const state = { session: first, token: "tok-1", restoreGate: null as Promise<void> | null, restores: 0, userId: first?.userId ?? "u1" }
  const provider: AuthProvider = {
    id: "development", label: "Development sign-in", needsPassword: false,
    signIn: async () => { state.session = { userId: state.userId, email: "ada@example.test", expiresAt: Date.now() + 3_600_000 }; state.token = "tok-2"; return state.session },
    restore: async () => { state.restores++; if (state.restoreGate && state.restores > 1) { await state.restoreGate; return null } return state.session },
    getAccessToken: async () => (state.session ? state.token : null),
    signOut: async () => { state.session = null },
  }
  return { state, provider }
}

const mount = (provider: AuthProvider, child: React.ReactNode = <Probe />) =>
  render(<ThemeProvider><SessionProvider config={parseConfig({})} providers={[provider]}><RequireSession>{child}</RequireSession><Probe /></SessionProvider></ThemeProvider>)

describe("session races", () => {
  beforeEach(() => resetNav("/app/documents"))

  it("a 401 for an OLD session does not end the NEWER one", async () => {
    const { provider } = controlled({ userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 3_600_000 })
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    stubApi(async ({ path }) => {
      if (path.endsWith("/preferences")) return json(200, PREFS)
      if (path.endsWith("/me")) return json(200, ME)
      await held
      return json(401, { code: "unauthenticated", reason: "expired" })
    })
    mount(provider)
    await waitFor(() => expect(screen.getAllByTestId("status")[0].textContent).toBe("signed-in"))
    const oldRequest = probe.api.request("GET", "/api/v1/slow").catch(() => "refused") // started with tok-1
    await act(async () => { await probe.signOut() })
    await act(async () => { await probe.signIn("development", { email: "ada@example.test" }) }) // a newer session, tok-2
    await act(async () => { release(); await oldRequest })
    expect(probe.status).toBe("signed-in")
    expect(probe.reason).toBe("none")
  })

  it("a 401 for the CURRENT session still ends it", async () => {
    const { provider } = controlled({ userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 3_600_000 })
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : path.endsWith("/me") ? json(200, ME) : json(401, { code: "unauthenticated", reason: "expired" })))
    mount(provider)
    await waitFor(() => expect(probe?.status).toBe("signed-in"))
    await act(async () => { await probe.api.request("GET", "/api/v1/other").catch(() => undefined) })
    await waitFor(() => expect(probe.status).toBe("signed-out"))
    expect(probe.reason).toBe("expired")
  })

  it("the expiry timer of an OLD session does not end a NEWER one", async () => {
    const { state, provider } = controlled({ userId: "u1", email: "ada@example.test", expiresAt: Date.now() + 100 })
    let release!: () => void
    state.restoreGate = new Promise<void>((r) => { release = r })
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)))
    mount(provider)
    await waitFor(() => expect(probe?.status).toBe("signed-in"))
    await waitFor(() => expect(state.restores).toBeGreaterThan(1), { timeout: 3000 }) // the timer fired and is waiting on restore()
    await act(async () => { await probe.signOut() })
    await act(async () => { await probe.signIn("development", { email: "ada@example.test" }) })
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 50)) }) // the late restore() says "no session"
    expect(probe.status).toBe("signed-in")
    expect(probe.reason).toBe("none")
  })
})

describe("unsaved settings across a re-sign-in", () => {
  beforeEach(() => resetNav("/app/settings"))

  function renderFor(userId: string) {
    const { provider } = controlled({ userId, email: `${userId}@example.test`, expiresAt: Date.now() + 3_600_000 })
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : json(200, { ...ME, id: userId })))
    return mount(provider, <SettingsWorkspace />)
  }
  const toggle = () => screen.findByRole("switch", { name: /larger text/i })

  it("gives the same user their unsaved change back, and never another user", async () => {
    const first = renderFor("user-a")
    fireEventClick(await toggle())
    expect((await toggle()).getAttribute("aria-checked")).toBe("true")
    first.unmount() // the session ended and the page was left
    const again = renderFor("user-a")
    await waitFor(async () => expect((await toggle()).getAttribute("aria-checked")).toBe("true"))
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy()
    again.unmount()
    renderFor("user-b")
    expect((await toggle()).getAttribute("aria-checked")).toBe("false")
    expect(screen.queryByText(/unsaved changes/i)).toBeNull()
  })

  it("an explicit sign-out drops the drafts", async () => {
    const first = renderFor("user-a")
    fireEventClick(await toggle())
    await act(async () => { await probe.signOut() })
    first.unmount()
    renderFor("user-a")
    expect((await toggle()).getAttribute("aria-checked")).toBe("false")
  })
})

function fireEventClick(el: HTMLElement) {
  act(() => { el.click() })
}
