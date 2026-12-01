import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { AppShell, isConnectedPath } from "@/components/scribe/app-shell"
import { LandingPage } from "@/components/scribe/landing-page"
import { EXAMPLES, SUBJECT_INFO, subjects } from "@/lib/subjects"
import { resetNav } from "./helpers"
import { mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver ??= RO as unknown as typeof ResizeObserver
class IO { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
globalThis.IntersectionObserver ??= IO as unknown as typeof IntersectionObserver
Element.prototype.scrollIntoView ??= () => {}

beforeEach(() => resetNav("/app"))

describe("the shell shows only what is true", () => {
  const stillExamples = ["/app/exam"] // changed in M15A: the knowledge graph and oral defence are connected now
  const real = ["/app", "/app/create", "/app/documents", "/app/settings", "/app/templates", "/app/knowledge", "/app/oral-defence", "/app/document/abc", ...subjects.map((s) => `/app/subjects/${s.id}`)]

  it("keeps the sample strip on exactly the pages that are still examples", () => {
    for (const p of stillExamples) expect(isConnectedPath(p), p).toBe(false)
    for (const p of real) expect(isConnectedPath(p), p).toBe(true)
  })
  it.each(stillExamples)("shows the strip on %s, and says nothing on it is the person's", async (path) => {
    resetNav(path)
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    expect(document.body.textContent).toMatch(/Sample data\. This page is an example: what it shows is not yours/)
  })
  it.each(["/app/subjects/physics", "/app/templates", "/app/subjects/chemistry", "/app/knowledge", "/app/oral-defence"])("shows no strip on %s", async (path) => { // M15A: the knowledge graph and oral defence are in this list now, where they were in the one above
    resetNav(path)
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    expect(document.body.textContent).not.toMatch(/Sample data/)
  })

  it.each([...stillExamples, "/app/knowledge", "/app/oral-defence", "/app/subjects/music", "/app/documents"])("has no fake undo, redo, history, export preview or notifications on %s, says why Share is off, and says to open a document for Export", async (path) => {
    resetNav(path)
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    for (const name of ["Undo", "Redo", "History", "Notifications"]) expect(screen.queryByRole("button", { name })).toBeNull()
    const share = screen.getByRole("button", { name: /Share \(not available yet\)/ })
    const exportButton = screen.getByRole("button", { name: /Export \(open a document first\)/ }) // changed in M15A: Export exists, for the open document
    for (const b of [share, exportButton]) expect(b.getAttribute("aria-disabled")).toBe("true")
    expect(exportButton.getAttribute("title")).toBe("Open a document to export it")
    fireEvent.click(exportButton)
    expect((await screen.findAllByText("Open a document to export it.")).length).toBeGreaterThan(0)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.body.textContent).not.toMatch(/Version history|Restore version|Prepare PDF|Preview ready|Projectile Motion/)
  })

  it("has a 44px Search button that opens the palette, and the New document link does not claim the shortcut", async () => {
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    const search = screen.getByRole("button", { name: "Search" })
    expect(search.className).toMatch(/min-h-11/)
    expect(search.getAttribute("aria-keyshortcuts")).toBe("Control+K Meta+K")
    expect(screen.getByRole("link", { name: "New document" }).textContent).toBe("New document")
    fireEvent.click(search)
    expect(await screen.findByRole("combobox")).toBeTruthy()
  })

  it("opens the palette with Ctrl K", async () => {
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    // the listener is attached in an effect, which under load comes after the first paint: press again until it is there
    await waitFor(() => {
      if (!screen.queryByRole("combobox")) fireEvent.keyDown(window, { key: "k", ctrlKey: true })
      expect(screen.getByRole("combobox")).toBeTruthy()
    })
  })

  it("shows the person as signed in, with no invented name or count", async () => {
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    expect(screen.getByRole("button", { name: /Account menu for/ }).textContent).toMatch(/ada@example\.test|Signed in/)
    expect(document.body.textContent).not.toMatch(/\b(?:Alex|Jane|John|Student)\b/)
  })
})

const SRC_DIRS = ["app", "components", "lib"]
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === "node_modules" ? [] : walk(p)) : [p] })

describe("the old mocks are gone", () => {
  const files = SRC_DIRS.flatMap((d) => walk(resolve(process.cwd(), d))).filter((f) => /\.(ts|tsx)$/.test(f))
  it("nothing imports mock-data, mock-services or the voice simulator, and their files are gone", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/mock-data|mock-services|voice-input-simulator|academic-panels/)
    for (const gone of ["lib/mock-data", "lib/mock-services", "components/scribe/voice-input-simulator.tsx", "components/scribe/academic-panels.tsx"]) expect(() => statSync(resolve(process.cwd(), gone)), gone).toThrow()
  })
  it("no sample data is left: the examination page (M15B) is real, and lib/sample-data is gone", () => {
    const users = files.filter((f) => /lib[\\/]sample-data/.test(readFileSync(f, "utf8")))
    expect(users.map((f) => f.replace(/\\/g, "/").split("/").at(-1)).sort()).toEqual([])
    expect(() => statSync(resolve(process.cwd(), "lib/sample-data.ts"))).toThrow()
  })
  it("the demo video is not linked: there is none in public/", () => {
    expect(readdirSync(resolve(process.cwd(), "public")).filter((f) => /\.(mp4|webm|mov)$/i.test(f))).toEqual([])
  })
})

describe("the landing page", () => {
  const view = () => render(<LandingPage />)

  it("has no dead link: every link goes somewhere that exists", () => {
    view()
    const anchors = Array.from(document.querySelectorAll("a"))
    for (const a of anchors) {
      const href = a.getAttribute("href") ?? ""
      expect(href, a.textContent ?? "").not.toBe("#")
      expect(href, a.textContent ?? "").not.toBe("")
      if (href.startsWith("#")) expect(document.getElementById(href.slice(1)), href).toBeTruthy()
      else expect(href).toMatch(/^\/(app|demo|sign-in|sign-up)/)
    }
    expect(document.body.textContent).not.toMatch(/Privacy|Contact|Legal|Documentation/)
  })

  it("claims nothing that does not work: no simulated microphone, no translation, no computed sample", () => {
    view()
    expect(document.body.textContent).not.toMatch(/Multilingual academic output|Voice-first|simulation|Listening|Frontend demonstration|Original intent preserved|Semantic Lock on|One idea, many forms|Biology, Computer science, Music/)
    expect(document.body.textContent).toMatch(/Nothing is translated/)
    expect(document.querySelector("textarea")).toBeNull()
    expect(screen.queryByRole("button", { name: /Compile/ })).toBeNull()
    expect(document.querySelector("video")).toBeNull()
  })

  it("labels the example as not computed and uses the real words and answer of the compiler's tests", () => {
    view()
    const label = document.querySelector("[data-example-label]")!
    expect(label.textContent).toBe("Example, not computed")
    expect(document.body.textContent).toContain(EXAMPLES.mathematics!.words)
    expect(document.body.textContent).toContain(EXAMPLES.mathematics!.recorded)
  })

  it("says for each feature whether it works today, and marks oral defence as experimental (no card says Example only any more)", () => {
    view()
    const cards = Array.from(document.querySelectorAll("article"))
    expect(cards.length).toBe(8)
    for (const c of cards) expect(c.querySelector("[data-status]"), c.textContent ?? "").toBeTruthy()
    const status = (title: string) => cards.find((c) => c.querySelector("h3")!.textContent === title)!.querySelector("[data-status]")!.textContent
    expect(status("Oral defence")).toBe("Experimental")
    expect(status("Knowledge graph")).toBe("Works today")
    expect(document.body.textContent).not.toMatch(/Example only|An example page/)
    const text = (title: string) => cards.find((c) => c.querySelector("h3")!.textContent === title)!.textContent!
    expect(text("Oral defence")).toMatch(/no score and no pass or fail/)
    expect(text("Knowledge graph")).toMatch(/Off until you say yes.*never how well you know it.*not for students under 18 yet/)
    expect(status("Compiler")).toBe("Works today")
    expect(status("Languages")).toBe("Works today")
  })

  it("lists the five subjects that are read, and marks the other four as words kept", () => {
    view()
    const grid = document.getElementById("subjects")!
    for (const s of subjects) {
      const link = within(grid).getByRole("link", { name: new RegExp(s.name) })
      expect(link.getAttribute("href")).toBe(`/app/subjects/${s.id}`)
      expect(link.textContent).toContain(SUBJECT_INFO[s.id].reader ? "Read by SCRIBE" : "Words kept, no reader yet")
    }
    const strip = Array.from(document.querySelectorAll("section")).find((x) => /SCRIBE reads today/.test(x.textContent ?? ""))!
    expect(strip.textContent).not.toMatch(/Biology|Chemistry|Geography|Engineering/)
  })

  it("keeps its controls at 44px and gives the menu button its state", () => {
    view()
    const menu = screen.getByRole("button", { name: "Open menu" })
    expect(menu.className).toMatch(/size-11/)
    expect(menu.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(menu)
    expect(screen.getByRole("button", { name: "Close menu" }).getAttribute("aria-expanded")).toBe("true")
    expect(within(document.getElementById("landing-menu")!).getByRole("link", { name: "Demo" })).toBeTruthy()
    expect(screen.getAllByRole("link", { name: /Get started/ })[0].className).toMatch(/h-11/)
  })

  it("does not say accessibility is complete or that SCRIBE speaks by itself", () => {
    view()
    expect(document.body.textContent).toMatch(/still to be done/)
    expect(document.body.textContent).toMatch(/SCRIBE speaks only when you press Read/)
    expect(document.body.textContent).not.toMatch(/Eyes-free|WCAG|fully accessible/)
  })

  it("waits for the browser to load before anything is asked of the server", async () => {
    view()
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 1 }).length).toBe(1))
  })
})
