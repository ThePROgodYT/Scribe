import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"
import { AppShell } from "@/components/scribe/app-shell"
import { SettingsWorkspace } from "@/components/scribe/settings-workspace"
import { NOT_YET_IN_EFFECT } from "@/lib/preferences"
import { resetNav } from "./helpers"
import { mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/settings"))

describe("settings tell what is really in effect (M14)", () => {
  it("lists the starting Semantic Lock and the speech rate as in effect, and the rest as not", () => {
    expect(NOT_YET_IN_EFFECT.has("semantic_lock")).toBe(false)
    expect(NOT_YET_IN_EFFECT.has("speech_rate")).toBe(false)
    expect([...NOT_YET_IN_EFFECT].sort()).toEqual(["input_language", "interface_language", "knowledge_graph_visible", "output_language", "spoken_feedback"])
  })
  it("says what the Semantic Lock default does, shows the speech rate for reading aloud, and says exactly which languages work", async () => {
    mountApp(<SettingsWorkspace />)
    const lock = await screen.findByRole("switch", { name: /Semantic Lock by default/ })
    expect(document.getElementById(lock.getAttribute("aria-labelledby")!)!.textContent).not.toMatch(/not yet in effect/i)
    expect(screen.getByText(/The Semantic Lock a new document starts with/)).toBeTruthy()
    expect(screen.getByLabelText(/Speech rate for reading objects aloud/)).toBeTruthy() // shown without turning spoken feedback on
    expect(document.body.textContent).toMatch(/reads Tamil in mathematics and physics documents/)
    expect(document.body.textContent).toMatch(/Nothing is translated/)
    expect(document.body.textContent).toMatch(/SCRIBE does not speak messages by itself yet/)
  })
})

describe("shell targets at 360px: the controls reported in M13 are at least 44px", () => {
  const has = (el: Element, ...tokens: string[]) => tokens.some((t) => el.className.split(/\s+/).includes(t))
  it("makes the SCRIBE home link, both navigation buttons and every sidebar link 44px", async () => {
    mountApp(<AppShell><p>page</p></AppShell>)
    const home = (await screen.findAllByRole("link", { name: "SCRIBE home" }))[0]
    expect(has(home, "min-h-11")).toBe(true)
    expect(has(home, "min-w-11")).toBe(true)
    expect(has(screen.getByRole("button", { name: "Close navigation" }), "size-11")).toBe(true)
    expect(has(screen.getByRole("button", { name: "Open navigation" }), "size-11")).toBe(true)
    const side = screen.getByRole("complementary", { name: "Main navigation" })
    const links = Array.from(side.querySelectorAll<HTMLAnchorElement>("nav a"))
    expect(links.length).toBeGreaterThan(8)
    for (const a of links) expect(has(a, "h-11"), a.textContent ?? "").toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }))
  })
})
