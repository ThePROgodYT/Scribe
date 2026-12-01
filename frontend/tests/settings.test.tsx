import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { RequireSession } from "@/components/scribe/require-session"
import { SessionProvider } from "@/components/scribe/session-provider"
import { SettingsWorkspace } from "@/components/scribe/settings-workspace"
import { ThemeProvider } from "@/components/scribe/theme-provider"
import { parseConfig } from "@/lib/auth/config"
import { ME, PREFS, fakeProvider, futureSession, json, resetNav, stubApi } from "./helpers"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})

function renderSettings() {
  const { provider } = fakeProvider({ session: futureSession() })
  return render(
    <ThemeProvider>
      <SessionProvider config={parseConfig({})} providers={[provider]}>
        <RequireSession><SettingsWorkspace /></RequireSession>
      </SessionProvider>
    </ThemeProvider>,
  )
}
const status = () => screen.getAllByRole("status").find((n) => n.getAttribute("aria-live") === "polite" && n.getAttribute("aria-atomic") === "true")!
const saveButton = () => screen.getByRole("button", { name: /^save changes$/i }) as HTMLButtonElement
const sw = (name: RegExp) => screen.getByRole("switch", { name })

describe("settings", () => {
  beforeEach(() => resetNav("/app/settings"))

  it("loads the real values, not sample ones, and shows the real email", async () => {
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, { ...PREFS, high_contrast: true }) : json(200, ME)))
    renderSettings()
    expect(await screen.findByRole("switch", { name: /high contrast/i })).toBeTruthy()
    expect(sw(/high contrast/i).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByText("ada@example.test")).toBeTruthy()
    expect(document.body.textContent).not.toContain("Avery Morgan")
    expect(saveButton().disabled).toBe(true)
  })

  it("really applies the presentation preferences once loaded", async () => {
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, { ...PREFS, high_contrast: true, larger_text: true, reduced_motion: true, density: "compact" }) : json(200, ME)))
    renderSettings()
    await screen.findByRole("switch", { name: /high contrast/i })
    const root = document.documentElement
    await waitFor(() => expect(root.classList.contains("high-contrast")).toBe(true))
    expect(root.classList.contains("large-text")).toBe(true)
    expect(root.classList.contains("reduce-motion")).toBe(true)
    expect(root.dataset.density).toBe("compact")
  })

  it("labels the preferences nothing uses yet as not in effect, and not the ones that are", async () => {
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)))
    renderSettings()
    await screen.findByRole("switch", { name: /semantic lock/i })
    expect(screen.getAllByText(/not yet in effect/i).length).toBeGreaterThanOrEqual(5)
    const lockLabel = document.getElementById(sw(/semantic lock/i).getAttribute("aria-labelledby")!)!
    expect(lockLabel.textContent).not.toMatch(/not yet in effect/i) // in effect since M14: the starting lock of a new document
    const highContrastLabel = document.getElementById(sw(/high contrast/i).getAttribute("aria-labelledby")!)!
    expect(highContrastLabel.textContent).not.toMatch(/not yet in effect/i)
  })

  it("saves only what changed with the version it was based on, announces it, and keeps focus", async () => {
    const calls = stubApi(({ method, path, body }) => {
      if (method === "PATCH" && path.endsWith("/preferences")) return json(200, { ...PREFS, ...body, version: 6 })
      return path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)
    })
    renderSettings()
    const toggle = await screen.findByRole("switch", { name: /larger text/i })
    toggle.focus()
    fireEvent.click(toggle)
    expect(status().textContent).toMatch(/unsaved changes/i)
    fireEvent.click(saveButton())
    await waitFor(() => expect(status().textContent).toBe("Saved."))
    const patch = calls.find((c) => c.method === "PATCH")!
    expect(patch.body).toEqual({ base_version: 5, larger_text: true })
    expect(document.activeElement).toBe(toggle)
    await waitFor(() => expect(document.documentElement.classList.contains("large-text")).toBe(true))
    expect(saveButton().disabled).toBe(true)
  })

  it("on a 409 shows what happened, reloads, never overwrites, and lets the user reapply", async () => {
    let head = { ...PREFS, version: 5 }
    const calls = stubApi(({ method, path, body }) => {
      if (!path.endsWith("/preferences")) return json(200, ME)
      if (method === "GET") return json(200, head)
      if (body!.base_version !== head.version) return json(409, { code: "stale_base", head_version: head.version })
      head = { ...head, ...body, version: head.version + 1 } as typeof head
      return json(200, head)
    })
    renderSettings()
    const toggle = await screen.findByRole("switch", { name: /larger text/i })
    head = { ...head, version: 6, density: "compact" } // changed on another device after the page loaded
    fireEvent.click(toggle)
    fireEvent.click(saveButton())

    const panel = await screen.findByRole("region", { name: /changed somewhere else/i })
    expect(status().textContent).toMatch(/not saved/i)
    expect(status().textContent).toMatch(/nothing was overwritten/i)
    expect(within(panel).getByText(/larger text/i)).toBeTruthy()
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1) // not retried behind the user's back
    expect(sw(/larger text/i).getAttribute("aria-checked")).toBe("false") // the page shows the current values
    expect((screen.getByLabelText(/interface density/i) as HTMLSelectElement).value).toBe("compact") // the other device's change is shown

    fireEvent.click(within(panel).getByRole("button", { name: /put my changes back/i }))
    expect(sw(/larger text/i).getAttribute("aria-checked")).toBe("true")
    expect(screen.queryByRole("region", { name: /changed somewhere else/i })).toBeNull()
    fireEvent.click(saveButton())
    await waitFor(() => expect(status().textContent).toBe("Saved."))
    const last = calls.filter((c) => c.method === "PATCH").at(-1)!
    expect(last.body).toEqual({ base_version: 6, larger_text: true })
  })

  it("keeps the change on screen and says so when the server is offline or unavailable, then saves on retry", async () => {
    let mode: "offline" | "503" | "ok" = "offline"
    stubApi(({ method, path, body }) => {
      if (method === "PATCH") {
        if (mode === "offline") throw new TypeError("Failed to fetch")
        if (mode === "503") return json(503, { code: "database_unavailable" })
        return json(200, { ...PREFS, ...body, version: 6 })
      }
      return path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)
    })
    renderSettings()
    const toggle = await screen.findByRole("switch", { name: /reduced motion/i })
    fireEvent.click(toggle)
    fireEvent.click(saveButton())
    await waitFor(() => expect(status().textContent).toMatch(/could not be reached/i))
    expect(status().textContent).toMatch(/still here/i)
    expect(sw(/reduced motion/i).getAttribute("aria-checked")).toBe("true")
    expect(document.documentElement.classList.contains("reduce-motion")).toBe(false) // not saved, so not applied
    mode = "503"
    fireEvent.click(saveButton())
    await waitFor(() => expect(status().textContent).toMatch(/not available/i))
    expect(sw(/reduced motion/i).getAttribute("aria-checked")).toBe("true")
    mode = "ok"
    fireEvent.click(saveButton())
    await waitFor(() => expect(status().textContent).toBe("Saved."))
    // the class is put on the page by an effect after the render that says "Saved.": wait for that signal, not for a moment in time
    await waitFor(() => expect(document.documentElement.classList.contains("reduce-motion")).toBe(true))
  })

  it("reports a failed load with a retry, and no invented values", async () => {
    stubApi(() => json(503, { code: "not_configured" }))
    renderSettings()
    expect(await screen.findByText(/could not be loaded/i)).toBeTruthy()
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy()
    expect(screen.queryByRole("switch")).toBeNull()
  })

  it("edits the display name with its own version, and ties a bad name to the field", async () => {
    const calls = stubApi(({ method, path, body }) => {
      if (method === "PATCH" && path.endsWith("/me")) return json(200, { ...ME, display_name: body!.display_name, version: 4 })
      return path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)
    })
    renderSettings()
    const name = (await screen.findByLabelText(/display name/i)) as HTMLInputElement
    fireEvent.change(name, { target: { value: "   " } })
    fireEvent.click(screen.getByRole("button", { name: /save name/i }))
    expect(name.getAttribute("aria-invalid")).toBe("true")
    expect(document.getElementById(name.getAttribute("aria-describedby")!)?.textContent).toMatch(/1 to 100/)
    fireEvent.change(name, { target: { value: "Ada L" } })
    fireEvent.click(screen.getByRole("button", { name: /save name/i }))
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && c.path.endsWith("/me"))).toBe(true))
    expect(calls.find((c) => c.method === "PATCH" && c.path.endsWith("/me"))!.body).toEqual({ base_version: 3, display_name: "Ada L" })
  })

  it("has a labelled sign-out", async () => {
    stubApi(({ path }) => (path.endsWith("/preferences") ? json(200, PREFS) : json(200, ME)))
    renderSettings()
    expect(await screen.findByRole("button", { name: /sign out/i })).toBeTruthy()
  })
})
