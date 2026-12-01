import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { AppShell } from "@/components/scribe/app-shell"
import { CreateDocument } from "@/components/scribe/create-document"
import { Dashboard } from "@/components/scribe/dashboard"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/create"))
const fill = async (title: string, words: string) => {
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: title } })
  fireEvent.change(screen.getByLabelText("Your words"), { target: { value: words } })
}
const creates = (m: { seen: { method: string; path: string }[] }) => m.seen.filter((s) => s.method === "POST" && s.path === "/api/v1/documents")

describe("create", () => {
  it("saves the exact words, untrimmed, with a key, and says compiling is not here yet", async () => {
    const m = mountApp(<CreateDocument />)
    const words = "  Velocity is\n\n   distance over TIME.  \n"
    await fill("Velocity", words)
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    expect(await screen.findByText("Saved as your words.")).toBeTruthy()
    const call = creates(m)[0] as unknown as { body: Record<string, unknown>; headers: Record<string, string> }
    expect(call.body.words).toBe(words)
    expect(call.body).toMatchObject({ title: "Velocity", subject: "physics", language: "en", words_language: "en" })
    expect(call.headers["idempotency-key"]).toMatch(/\S/)
    expect([...m.stub.docs.values()][0].words[0].text).toBe(words)
    expect(screen.getByRole("link", { name: "Open the document" }).getAttribute("href")).toMatch(/^\/app\/document\/[0-9a-f-]{36}$/)
  })

  it("shows no fake stages and no sample result", async () => {
    mountApp(<CreateDocument />)
    await fill("Anything", "Some words")
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText(/saved as your words/i)
    expect(document.body.textContent).not.toMatch(/projectile|v₀|trajectory|parsing|understanding|checking|stage/i)
    expect(screen.queryByRole("progressbar")).toBeNull()
  })

  it("repeats the same request with the same key when the answer was lost, and makes one document", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("Once", "only once")
    const real = globalThis.fetch
    let lose = true
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { const r = await real(...a); if (lose && (a[1]?.method ?? "GET") === "POST") { lose = false; throw new TypeError("connection lost") } return r })
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    expect(await screen.findByText(/not certain whether this was saved/i)).toBeTruthy()
    expect((screen.getByLabelText("Your words") as HTMLTextAreaElement).value).toBe("only once")
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText(/saved as your words/i)
    const keys = creates(m).map((c) => (c as unknown as { headers: Record<string, string> }).headers["idempotency-key"])
    expect(keys.length).toBe(2)
    expect(keys[0]).toBe(keys[1])
    expect(m.stub.docs.size).toBe(1)
  })

  it("uses a new key for a new document", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("First", "one")
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText(/saved as your words/i)
    fireEvent.click(screen.getByRole("button", { name: "Write another" }))
    await fill("First", "one") // the very same words: still a new thing
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await waitFor(() => expect(m.stub.docs.size).toBe(2))
    const keys = creates(m).map((c) => (c as unknown as { headers: Record<string, string> }).headers["idempotency-key"])
    expect(new Set(keys).size).toBe(2)
  })

  it("does not send a double click twice", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("Fast", "fast")
    const go = screen.getByRole("button", { name: "Create document" })
    fireEvent.click(go)
    fireEvent.click(go)
    await screen.findByText(/saved as your words/i)
    expect(creates(m).length).toBe(1)
  })

  it("asks for a title and does not send an empty or space-only request", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("  ", "words")
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/give it a title/i)
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "T" } })
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "   \n  " } })
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/only spaces/i)
    expect(creates(m).length).toBe(0)
  })

  it("keeps the words and says which limit was reached", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("Limit", "my words")
    m.stub.hooks.failNext.push({ match: /POST/, status: 422, body: { code: "limit_reached", limit: "documents", max: 500 } })
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toMatch(/limit.*number of documents.*500/i)
    expect(alert.textContent).toMatch(/words are still here/i)
    expect((screen.getByLabelText("Your words") as HTMLTextAreaElement).value).toBe("my words")
  })

  it("counts characters the way the server does, and refuses more than 20000", async () => {
    const m = mountApp(<CreateDocument />)
    await fill("Long", "😀".repeat(20000)) // 20000 characters, 40000 UTF-16 units
    expect(screen.getByText(/20000 of 20000 characters/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Your words"), { target: { value: "😀".repeat(20001) } })
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/at most 20000/)
    expect(creates(m).length).toBe(0)
  })

  it("shows markup in the title as text on the result page", async () => {
    mountApp(<CreateDocument />)
    await fill("<img src=x onerror=alert(1)>", "w")
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText(/saved as your words/i)
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("<img src=x onerror=alert(1)>")
    expect(document.querySelector("img")).toBeNull()
  })
})

describe("dashboard", () => {
  it("shows the person's own recent documents with real counts, and no sample activity", async () => {
    mountApp(<Dashboard />, { setup: (s) => { s.seed(USER, { title: "Waves", words: "w", objects: [{ kind: "label", payload: { text: "a" } }, { kind: "label", payload: { text: "b" } }] }); s.seed("22222222-2222-4222-8222-000000000002", { title: "Not mine" }) } })
    expect((await screen.findAllByText("Waves")).length).toBeGreaterThan(0)
    expect(screen.getByText("2 objects")).toBeTruthy()
    expect(screen.queryByText("Not mine")).toBeNull()
    expect(document.body.textContent).not.toMatch(/Projectile|Binary Search|Revisited the definition|Added a model assumption|Avery/i)
    expect(screen.getByRole("link", { name: /continue recent work/i }).getAttribute("href")).toMatch(/^\/app\/document\//)
  })

  it("invents no totals: only what the first page says", async () => {
    mountApp(<Dashboard />, { setup: (s) => { for (let i = 1; i <= 7; i++) s.seed(USER, { title: `D${i}` }) } })
    expect(await screen.findByText(/Your 5 most recently updated documents. There are more in the library/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\b7 documents\b|\b12\b/)
  })

  it("says what is not available yet instead of showing examples as the person's", async () => {
    mountApp(<Dashboard />)
    expect((await screen.findAllByText("You have no documents yet")).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Not available yet\./).length).toBe(2) // changed in M15A: knowledge continuity is real now (the knowledge graph page), so three became two
    expect(document.querySelector("[data-graph-card]")!.textContent).toMatch(/Off until you turn it on.*Not for students under 18 yet/)
    expect(screen.getByRole("link", { name: /start examination/i }).textContent).toMatch(/not connected yet/i)
  })

  it("explains an error and tries again", async () => {
    mountApp(<Dashboard />, { setup: (s) => { s.seed(USER, { title: "After retry" }); s.hooks.failNext.push({ match: /GET/, status: 503 }) } })
    // the account provider reads /me first; the failure may land there or on the list: either way a retry button shows up
    const retry = await screen.findByRole("button", { name: /try again/i })
    fireEvent.click(retry)
    expect((await screen.findAllByText("After retry")).length).toBeGreaterThan(0)
  })
})

describe("the shell", () => {
  it("drops the Sample data strip from connected pages and disables what has no backend, with the reason", async () => {
    resetNav("/app/documents")
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    expect(document.body.textContent).not.toMatch(/Sample data/i)
    const exportButton = screen.getByRole("button", { name: /export \(open a document first\)/i }) // changed in M15A: export exists, on a document page, and the shell says so here
    expect(exportButton.getAttribute("aria-disabled")).toBe("true")
    expect(exportButton.getAttribute("title")).toMatch(/open a document to export it/i)
    fireEvent.click(exportButton)
    expect((await screen.findAllByText("Open a document to export it.")).length).toBeGreaterThan(0)
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull() // the document page has its own, real ones
    expect(screen.queryByRole("button", { name: "History" })).toBeNull()
  })

  it("keeps the Sample data strip on a page that is still examples", async () => {
    resetNav("/app/exam") // changed in M15A: the knowledge graph is real now; only the examination page is still an example
    mountApp(<AppShell><p>page</p></AppShell>)
    await screen.findByText("page")
    expect(screen.getAllByText(/Sample data/i).length).toBeGreaterThan(0)
  })
})
