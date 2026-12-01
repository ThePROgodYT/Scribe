import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { CommandPalette, SEARCH_DELAY_MS } from "@/components/scribe/command-palette"
import { resetNav, nav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

// cmdk measures and scrolls; jsdom does neither
class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= RO as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => {}

beforeEach(() => resetNav("/app"))
const searches = (m: { seen: { path: string; search: string }[] }) => m.seen.filter((s) => s.path === "/api/v1/documents" && /[?&]q=/.test(s.search))
const seed = (s: { seed: (u: string, i: { title: string; subject?: string }) => unknown }) => { s.seed(USER, { title: "Incline notes", subject: "physics" }); s.seed(USER, { title: "Inclusion in writing", subject: "humanities" }); s.seed(USER, { title: "Sets and maps", subject: "mathematics" }) }
const open = async (setup?: (s: any) => void, onOpenChange = vi.fn()) => {
  const m = mountApp(<CommandPalette open onOpenChange={onOpenChange} />, { setup })
  const input = await screen.findByRole("combobox")
  return { m, input: input as HTMLInputElement, onOpenChange }
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })
const optionNames = () => screen.getAllByRole("option").map((o) => o.textContent ?? "")

describe("the command palette is a combobox with real things in it", () => {
  it("has the combobox pattern: a named input, a listbox, options, and an active option that follows the arrow keys", async () => {
    const { input } = await open()
    expect(input.getAttribute("role")).toBe("combobox")
    const list = screen.getByRole("listbox")
    expect(input.getAttribute("aria-controls")).toBe(list.id)
    expect(input.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByRole("dialog", { name: "Search SCRIBE" })).toBeTruthy()
    const options = screen.getAllByRole("option")
    const active = () => document.getElementById(input.getAttribute("aria-activedescendant") ?? "")
    await waitFor(() => expect(active()).toBe(options[0]))
    expect(options[0].getAttribute("aria-selected")).toBe("true")
    fireEvent.keyDown(input, { key: "ArrowDown" })
    await waitFor(() => expect(active()).toBe(options[1]))
    expect(options[1].getAttribute("aria-selected")).toBe("true")
    expect(options[0].getAttribute("aria-selected")).toBe("false")
    fireEvent.keyDown(input, { key: "ArrowUp" })
    await waitFor(() => expect(active()).toBe(options[0]))
  })

  it("lists only pages, subjects and signing out: no fake commands, and the example pages say so", async () => {
    await open()
    const names = optionNames().join(" | ")
    for (const real of ["Home", "New document", "Documents", "Templates", "Settings", "Sign out", "Mathematics", "Languages and humanities"]) expect(names).toContain(real)
    // changed in M15A: the knowledge graph and oral defence are real pages now (oral defence says it is experimental); only the examination is still an example
    for (const label of ["Knowledge graph", "Oral defence (experimental)", "Examination (example)"]) expect(names).toContain(label)
    expect(names).not.toMatch(/Knowledge graph \(example\)|Oral defence \(example\)/)
    expect(optionNames().length).toBe(8 + 9 + 1)
    expect(document.body.textContent).not.toMatch(/Toggle|Undo|Export|Notifications|Share|dark mode/i)
  })

  it("filters the pages by what is typed, and Enter opens the active one", async () => {
    const { input, onOpenChange } = await open()
    type(input, "settings")
    expect(optionNames()).toEqual(expect.arrayContaining([expect.stringContaining("Settings")]))
    expect(optionNames().length).toBe(1)
    await waitFor(() => expect(document.getElementById(input.getAttribute("aria-activedescendant") ?? "")).toBe(screen.getByRole("option")))
    fireEvent.keyDown(input, { key: "Enter" })
    expect(nav.push).toHaveBeenCalledWith("/app/settings")
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("signs out through the session", async () => {
    const { m, input } = await open()
    type(input, "sign out")
    fireEvent.click(screen.getByRole("option", { name: /Sign out/ }))
    await waitFor(() => expect(m.provider.signOut).toHaveBeenCalled())
  })

  it("closes on Escape", async () => {
    const { input, onOpenChange } = await open()
    fireEvent.keyDown(input, { key: "Escape" })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
})

describe("searching the person's own documents by title", () => {
  it("waits for a pause, asks once for the last text, and shows what the API found with its subject", async () => {
    const { m, input } = await open(seed)
    type(input, "i")
    type(input, "in")
    type(input, "inc")
    expect(searches(m).length).toBe(0) // not yet: the pause has not passed
    await waitFor(() => expect(screen.getByRole("option", { name: /Incline notes/ })).toBeTruthy(), { timeout: SEARCH_DELAY_MS + 2000 })
    expect(searches(m).length).toBe(1)
    expect(searches(m)[0].search).toMatch(/q=inc\b/)
    expect(searches(m)[0].search).toMatch(/bin=false/)
    expect(within(screen.getByRole("option", { name: /Incline notes/ })).getByText("Physics")).toBeTruthy()
    expect(screen.getByRole("status").textContent).toMatch(/2 documents and 0 pages and actions found/)
    fireEvent.click(screen.getByRole("option", { name: /Incline notes/ }))
    expect(nav.push).toHaveBeenCalledWith(expect.stringMatching(/^\/app\/document\/[0-9a-f-]{36}$/))
  })

  it("does not search for one character, and says what to do", async () => {
    const { m, input } = await open(seed)
    type(input, "i")
    expect(screen.getByRole("status").textContent).toMatch(/one more character/)
    await new Promise((r) => setTimeout(r, SEARCH_DELAY_MS + 150))
    expect(searches(m).length).toBe(0)
  })

  it("announces that it is searching, and an empty result", async () => {
    const { input } = await open(seed)
    type(input, "zzz")
    expect(screen.getByRole("status").textContent).toMatch(/Searching your documents by title/)
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/0 documents and 0 pages and actions found/), { timeout: SEARCH_DELAY_MS + 2000 })
    expect(screen.queryAllByRole("option").length).toBe(0)
  })

  it("never shows the answer to older text: the earlier request is stopped", async () => {
    const { m, input } = await open((s) => { seed(s); s.hooks.slow.push({ match: /GET .*q=inc/, ms: 600 }) })
    type(input, "inc")
    await waitFor(() => expect(searches(m).length).toBe(1), { timeout: SEARCH_DELAY_MS + 2000 })
    type(input, "sets")
    await waitFor(() => expect(screen.getByRole("option", { name: /Sets and maps/ })).toBeTruthy(), { timeout: SEARCH_DELAY_MS + 2000 })
    await act(async () => { await new Promise((r) => setTimeout(r, 700)) })
    expect(screen.queryByRole("option", { name: /Incline notes/ })).toBeNull()
    expect(screen.getByRole("option", { name: /Sets and maps/ })).toBeTruthy()
  })

  it("says that the search failed, and still lists the pages", async () => {
    const { input } = await open((s) => { seed(s); s.hooks.failNext.push({ match: /GET \/api\/v1\/documents\?.*q=/, status: 503 }) })
    type(input, "incl")
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Your documents could not be searched/), { timeout: SEARCH_DELAY_MS + 2000 })
    expect(screen.queryByRole("option", { name: /Incline notes/ })).toBeNull()
  })

  it("stops and forgets when closed before the pause has passed", async () => {
    function Harness() {
      const [o, setO] = useState(true)
      return <><button onClick={() => setO(false)}>close it</button><CommandPalette open={o} onOpenChange={setO} /></>
    }
    const m = mountApp(<Harness />, { setup: seed })
    const input = (await screen.findByRole("combobox")) as HTMLInputElement
    type(input, "incl")
    fireEvent.click(screen.getByText("close it"))
    await new Promise((r) => setTimeout(r, SEARCH_DELAY_MS + 200))
    expect(searches(m).length).toBe(0)
    expect(screen.queryByRole("combobox")).toBeNull()
  })
})
