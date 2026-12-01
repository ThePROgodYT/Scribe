import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { AppShell } from "@/components/scribe/app-shell"
import { DocumentPage } from "@/components/scribe/document-page"
import { saver } from "@/lib/files"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

let saved: { name: string; bytes: Uint8Array }[] = []
beforeEach(() => {
  resetNav("/app/document/x")
  saved = []
  vi.spyOn(saver, "save").mockImplementation((bytes, name) => { saved.push({ name, bytes }) })
})
afterEach(() => vi.restoreAllMocks())

type Env = ReturnType<typeof mountApp>
const open = (opts: { deleted?: boolean } = {}) => {
  let id = ""
  const m = mountApp(<AppShell><Lazy get={() => id} /></AppShell>, { setup: (s) => { id = s.seed(USER, { title: "Projectile motion", words: "x = 1", deleted: opts.deleted, objects: [{ kind: "paragraph", payload: { text: "A ball is thrown." } }] }).id } })
  return { ...m, id: () => id }
}
function Lazy({ get }: { get: () => string }) { return <DocumentPage id={get()} /> }
const exportCalls = (m: Env) => m.seen.filter((s) => s.method === "POST" && /\/export$/.test(s.path))
async function openExport() {
  fireEvent.click(await screen.findByRole("button", { name: "Export" }))
  return screen.findByRole("heading", { name: /Export “Projectile motion”/ })
}
const make = () => fireEvent.click(screen.getByRole("button", { name: /Make the file/ }))

describe("export of one document", () => {
  it("offers the five formats and an appendix, and says before anything is made what the file states and leaves out", async () => {
    open()
    await openExport()
    for (const name of [/Word/, /PDF/, /LaTeX/, /HTML/, /Markdown/]) expect(screen.getByRole("radio", { name })).toBeTruthy()
    expect(screen.getByRole("checkbox", { name: /appendix.*original words exactly as given/i })).toBeTruthy()
    const text = document.querySelector("[data-export]")!.textContent!
    expect(text).toMatch(/word of its verdict.*A verdict is not a mark/)
    expect(text).toMatch(/what was checked and what was not/)
    expect(text).toMatch(/No fact was checked against any source/)
    expect(text).toMatch(/No drawing is in the file/)
    expect(text).toMatch(/held, rejected or overtaken are only counted.*not part of the file/)
    expect(text).toMatch(/not kept by SCRIBE: there is no link/)
    expect(text).toMatch(/Word and PDF refuse, and say which object/)
    expect(text).toMatch(/not an answer script/)
  })

  it("asks for the version on the page, sends the token in a header only, saves under a safe name, and keeps nothing in the browser", async () => {
    const m = open()
    await openExport()
    const stored = () => JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])
    const before = stored()
    fireEvent.click(screen.getByRole("radio", { name: /LaTeX/ }))
    fireEvent.click(screen.getByRole("checkbox", { name: /appendix/i }))
    make()
    expect(await screen.findByText(/Saved as Projectile motion\.tex/)).toBeTruthy()
    const call = exportCalls(m)[0]
    expect(call.body).toEqual({ base_version: 1, format: "latex", appendix: true })
    expect(call.headers.authorization).toBe(`Bearer ${m.token}`)
    expect(call.path + call.search).not.toContain(m.token)
    expect(saved.map((s) => s.name)).toEqual(["Projectile motion.tex"])
    expect(new TextDecoder().decode(saved[0].bytes)).toMatch(/The original words/)
    expect(document.querySelector("[data-export-done]")!.textContent).toMatch(/SCRIBE keeps no copy/)
    expect(stored()).toBe(before) // no file, no name, no choice was written to the browser's storage
  })

  it("names the format that was asked for in the file name", async () => {
    open()
    await openExport()
    for (const [label, ext] of [["Word", "docx"], ["PDF", "pdf"], ["HTML", "html"], ["Markdown", "md"]] as const) {
      fireEvent.click(screen.getByRole("radio", { name: new RegExp(label) }))
      make()
      await waitFor(() => expect(saved.at(-1)?.name).toBe(`Projectile motion.${ext}`))
    }
  })

  it("says in words that it is making the file, can be cancelled, and then says nothing was saved", async () => {
    const m = open()
    await openExport()
    m.stub.hooks.slow.push({ match: /export/, ms: 4000 })
    make()
    const status = document.querySelector("[data-export-status]")!
    await waitFor(() => expect(status.textContent).toMatch(/Making your Word file\. This can take up to 50 seconds\. Nothing is stored\./))
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(screen.queryByRole("button", { name: /Make the file/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(status.textContent).toBe("Cancelled. Nothing was saved."))
    expect(document.body.textContent).toMatch(/The server may still finish making the file, but nothing is stored/)
    expect(saved).toEqual([])
    expect(screen.getByRole("button", { name: /Make the file/ })).toBeTruthy()
  })

  it("on 429 says the wait in words, keeps the choices, does not ask again by itself, and lets the person try again after the wait", async () => {
    const m = open()
    await openExport()
    m.practice.limitNext(/export/, "export", 2)
    fireEvent.click(screen.getByRole("radio", { name: /Markdown/ }))
    fireEvent.click(screen.getByRole("checkbox", { name: /appendix/i }))
    make()
    const box = await screen.findByText(/Too many exports in a short time\. Wait 2 seconds, then try again\. Nothing was changed, and what you typed is kept\./)
    expect(box.getAttribute("role")).toBe("alert")
    const retry = screen.getByRole("button", { name: /Try again \(in 2 seconds\)/ }) as HTMLButtonElement
    expect(retry.disabled).toBe(true)
    expect((screen.getByRole("radio", { name: /Markdown/ }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole("checkbox", { name: /appendix/i }) as HTMLInputElement).checked).toBe(true)
    await waitFor(() => expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 4000 })
    expect(document.querySelector("[data-countdown]")!.textContent).toBe("You can try again now.")
    expect(exportCalls(m).length).toBe(1) // nothing was sent while it waited
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText(/Saved as Projectile motion\.md/)).toBeTruthy()
    expect(exportCalls(m).length).toBe(2)
    expect(exportCalls(m)[1].body).toEqual({ base_version: 1, format: "markdown", appendix: true })
  })

  it.each([
    [{ status: 503, body: { code: "export_unavailable", reason: "no_pandoc" } }, /Pandoc is not installed on this server, so DOCX and PDF cannot be made\. LaTeX, HTML and Markdown may still work\./],
    [{ status: 503, body: { code: "export_unavailable", reason: "no_typst" } }, /The PDF engine is not installed/],
    [{ status: 504, body: { code: "export_timeout" } }, /took too long, so the server stopped it\. Nothing was stored\./],
    [{ status: 500, body: { code: "export_failed" } }, /could not be made\. Nothing was stored\./],
    [{ status: 422, body: { code: "unparseable", object_ids: ["a"] } }, /could not be made into a real one, so nothing was exported.*1 object affected/],
    [{ status: 422, body: { code: "unsupported_glyphs", characters: ["☃"] } }, /cannot show some of the characters.*☃/],
    [{ status: 422, body: { code: "unsafe_content" } }, /cannot be exported safely/],
    [{ status: 422, body: { code: "limit_reached", limit: "export_blocks", max: 1900 } }, /limit on the length of one exported file \(1900 blocks\) \(1900\)/],
    [{ status: 422, body: { code: "limit_reached", limit: "export_bytes", max: 20971520 } }, /the size of one exported file/],
    [{ status: 503, body: { code: "busy" } }, /busy with other work/],
  ])("says in words what happened for %j", async (failure, words) => {
    const m = open()
    await openExport()
    m.stub.hooks.failNext.push({ match: /export/, ...failure })
    make()
    const alert = await screen.findByText(words)
    expect(alert.closest("[data-problem]")).toBeTruthy()
    expect(saved).toEqual([])
  })

  it("on a document that changed meanwhile, says so, shows the current version and exports nothing old", async () => {
    const m = open()
    await openExport()
    m.stub.external(m.id(), (d) => { d.title = "Projectile motion, revised" })
    make()
    expect(await screen.findByText(/changed somewhere else, so nothing was saved/)).toBeTruthy()
    expect(document.body.textContent).toMatch(/The page now shows the current version\. Choose the format again/)
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    await waitFor(() => expect(document.body.textContent).toMatch(/\(version 2\)|now \(version 2\)/))
    expect(saved).toEqual([])
  })

  it("does not export a document in the bin, and says why", async () => {
    open({ deleted: true })
    await openExport()
    expect(document.body.textContent).toMatch(/in the bin\. Restore it to export it/)
    expect((screen.getByRole("button", { name: /Make the file/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("is 44px and labelled: radios in labels, a status region, buttons with min-h-11", async () => {
    open()
    await openExport()
    for (const b of [screen.getByRole("button", { name: /Make the file/ })]) expect(b.className).toMatch(/min-h-11/)
    for (const r of screen.getAllByRole("radio")) expect(r.closest("label")!.className).toMatch(/min-h-11/)
    expect(document.querySelector("[data-export-status][role=status]")).toBeTruthy()
  })
})

describe("the shell's Export", () => {
  it("opens the export of the document that is open, and says so by name", async () => {
    open()
    const button = await screen.findByRole("button", { name: "Export Projectile motion" })
    expect(button.getAttribute("aria-disabled")).toBeNull()
    expect(button.className).toMatch(/min-h-11/)
    fireEvent.click(button)
    const heading = await screen.findByRole("heading", { name: /Export “Projectile motion”/ })
    await waitFor(() => expect(document.activeElement).toBe(heading))
  })
  it("on a page with no document says to open one, and asks the server for nothing", async () => {
    resetNav("/app/documents")
    const m = mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    const button = screen.getByRole("button", { name: /Export \(open a document first\)/ })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    fireEvent.click(button)
    expect((await screen.findAllByText("Open a document to export it.")).length).toBeGreaterThan(0)
    expect(exportCalls(m).length).toBe(0)
    expect(within(document.body).queryByText(/not available yet/)).toBeNull()
  })
})
