import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { DocumentsLibrary } from "@/components/scribe/documents-library"
import { mergePage, startOfDay, toListQuery, NO_FILTERS } from "@/lib/documents/use-library"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/documents"))
const rows = () => screen.queryAllByRole("listitem").filter((li) => li.hasAttribute("data-row"))
const titles = () => rows().map((r) => within(r).getAllByRole("link")[0].textContent)
const row = (title: string) => rows().find((r) => within(r).queryByRole("link", { name: title }))!
const names = (n: number, prefix = "Doc") => Array.from({ length: n }, (_, i) => `${prefix} ${String(i + 1).padStart(2, "0")}`)
const docsCalls = (m: { seen: { method: string; path: string; search: string }[] }) => m.seen.filter((s) => s.method === "GET" && s.path === "/api/v1/documents")

describe("library: the list", () => {
  it("shows the real empty state, no sample data, and says the search is for titles only", async () => {
    const m = mountApp(<DocumentsLibrary />)
    expect(await screen.findByText("You have no documents yet")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Projectile|Binary search|Sample data|local demo/i)
    expect(screen.getByText(/searches titles only, not what is inside/i)).toBeTruthy()
    expect(m.seen.some((s) => s.path === "/api/v1/documents" && s.search.includes("bin=false"))).toBe(true)
  })

  it("lists the person's documents and not another person's", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "Newton's laws", words: "F = ma" }); s.seed("22222222-2222-4222-8222-000000000002", { title: "Someone else's" }) } })
    expect(await screen.findByText("Newton's laws")).toBeTruthy()
    expect(screen.queryByText("Someone else's")).toBeNull()
    expect(screen.getByText("F = ma")).toBeTruthy()
  })

  it("pages with a cursor and Load more, without a document twice", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => names(25).forEach((t) => s.seed(USER, { title: t })) })
    await waitFor(() => expect(rows().length).toBe(20))
    expect(screen.getByText(/20 documents shown. There are more/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Load more" }))
    await waitFor(() => expect(rows().length).toBe(25))
    expect(new Set(titles()).size).toBe(25)
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull()
    expect(new URLSearchParams(docsCalls(m).at(-1)!.search).get("cursor")).toBeTruthy()
  })

  it("merges pages by id: a document that arrives twice is shown once", () => {
    const d = (id: string) => ({ id, title: id, subject: "physics", language: "en", status: "draft", favourite: false, mode: "practice", excerpt: "", object_count: 0, version: 1, created_at: "", updated_at: "", deleted_at: null })
    expect(mergePage([d("a"), d("b")], [d("b"), d("c")]).map((x) => x.id)).toEqual(["a", "b", "c"])
  })

  it("turns the date filters into local days with the API's exclusive end", () => {
    const from = startOfDay("2026-03-05")!
    const to = startOfDay("2026-03-05", 1)!
    expect(new Date(to).getTime() - new Date(from).getTime()).toBeGreaterThanOrEqual(23 * 3600_000)
    expect(startOfDay("not a date")).toBeUndefined()
    const q = toListQuery({ ...NO_FILTERS, q: "  kin  ", favourite: true, subject: "physics", from: "2026-03-05", to: "2026-03-06", sort: "updated" })
    expect(q).toMatchObject({ q: "kin", favourite: true, subject: "physics", sort: "updated", bin: false, limit: 20 })
    expect(q.updatedFrom && q.updatedTo).toBeTruthy()
  })

  it("says the server could not be reached, keeps nothing stale, and tries again on request", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "Kept" }); s.hooks.failNext.push({ match: /GET \/api\/v1\/documents\?/, status: 503 }) } })
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(screen.getByText(/could not be loaded/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(await screen.findByText("Kept")).toBeTruthy()
  })

  it("says it is offline when the request never arrives", async () => {
    mountApp(<DocumentsLibrary />)
    await screen.findByText("You have no documents yet")
    const real = globalThis.fetch
    let offline = true
    vi.stubGlobal("fetch", (...a: Parameters<typeof fetch>) => (offline ? Promise.reject(new TypeError("Failed to fetch")) : real(...a)))
    fireEvent.click(screen.getByRole("button", { name: "Bin" }))
    expect(await screen.findByText(/server could not be reached/i)).toBeTruthy()
    expect(screen.getByText(/you may be offline/i)).toBeTruthy()
    offline = false
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(await screen.findByText("The bin is empty")).toBeTruthy()
  })

  it("shows markup in a title as text, never as HTML", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "<img src=x onerror=alert(1)> <b>bold</b>", words: "<script>alert(1)</script>" }) })
    await waitFor(() => expect(rows().length).toBe(1))
    expect(titles()[0]).toBe("<img src=x onerror=alert(1)> <b>bold</b>")
    expect(document.querySelector("img")).toBeNull()
    expect(document.querySelector("b")).toBeNull()
    expect(document.querySelector("script")).toBeNull()
  })
})

describe("library: filters, search and races", () => {
  it("asks the API for favourites, subject and sort, not the page", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "Fav", favourite: true }); s.seed(USER, { title: "Plain", subject: "music" }) } })
    await waitFor(() => expect(rows().length).toBe(2))
    fireEvent.click(screen.getByRole("button", { name: "Favourites" }))
    await waitFor(() => expect(titles()).toEqual(["Fav"]))
    fireEvent.click(screen.getByRole("button", { name: "Favourites" }))
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "music" } })
    await waitFor(() => expect(titles()).toEqual(["Plain"]))
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "updated" } })
    await waitFor(() => expect(new URLSearchParams(docsCalls(m).at(-1)!.search).get("sort")).toBe("updated"))
    expect(docsCalls(m).some((c) => new URLSearchParams(c.search).get("favourite") === "true")).toBe(true)
  })

  it("waits for a pause in typing before it searches", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "Kinematics" }); s.seed(USER, { title: "Optics" }) } })
    await waitFor(() => expect(rows().length).toBe(2))
    const before = docsCalls(m).length
    const box = screen.getByRole("searchbox", { name: /search titles/i })
    fireEvent.change(box, { target: { value: "k" } })
    fireEvent.change(box, { target: { value: "ki" } })
    fireEvent.change(box, { target: { value: "kin" } })
    expect(docsCalls(m).length).toBe(before)
    await waitFor(() => expect(titles()).toEqual(["Kinematics"]), { timeout: 2000 })
    expect(docsCalls(m).length).toBe(before + 1)
    expect(new URLSearchParams(docsCalls(m).at(-1)!.search).get("q")).toBe("kin")
  })

  it("never shows a slow answer that belongs to an older filter", async () => {
    mountApp(<DocumentsLibrary />, {
      setup: (s) => {
        s.seed(USER, { title: "Plain one" })
        s.seed(USER, { title: "Starred one", favourite: true })
        s.hooks.slow.push({ match: /GET \/api\/v1\/documents\?(?!.*favourite)/, ms: 400 })
      },
    })
    fireEvent.click(await screen.findByRole("button", { name: "Favourites" }))
    await waitFor(() => expect(titles()).toEqual(["Starred one"]))
    await new Promise((r) => setTimeout(r, 600)) // the slow first answer arrives now
    expect(titles()).toEqual(["Starred one"])
    expect(screen.queryByText("Plain one")).toBeNull()
  })
})

describe("library: row actions", () => {
  it("two quick favourites do not conflict with each other: the second uses the version the first made", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Star me" }) })
    const star = await screen.findByRole("button", { name: "Favourite Star me" })
    fireEvent.click(star)
    fireEvent.click(screen.getByRole("button", { name: "Favourite Star me" }))
    await waitFor(() => expect(m.seen.filter((s) => s.method === "PATCH").length).toBe(2))
    await waitFor(() => expect(m.stub.docs.values().next().value!.version).toBe(3))
    const patches = m.seen.filter((s) => s.method === "PATCH").map((s) => [s.body.base_version, s.body.favourite])
    expect(patches).toEqual([[1, true], [2, false]])
    expect(m.stub.docs.values().next().value!.favourite).toBe(false)
    expect(screen.getByRole("button", { name: "Favourite Star me" }).getAttribute("aria-pressed")).toBe("false")
    expect(screen.queryByText(/changed somewhere else/i)).toBeNull()
  })

  it("puts the favourite back when the server refused, and says so", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Star me" }) })
    const star = await screen.findByRole("button", { name: "Favourite Star me" })
    m.stub.hooks.failNext.push({ match: /PATCH/, status: 503 })
    fireEvent.click(star)
    expect(screen.getByRole("button", { name: "Favourite Star me" }).getAttribute("aria-pressed")).toBe("true") // optimistic, for a moment
    await waitFor(() => expect(screen.getByRole("button", { name: "Favourite Star me" }).getAttribute("aria-pressed")).toBe("false"))
    expect(screen.getAllByRole("status")[0].textContent).toMatch(/could not change the favourite of star me/i)
    expect(m.stub.docs.values().next().value!.favourite).toBe(false)
  })

  it("asks again once when the document changed somewhere else, because 'set to X' is safe to repeat", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Star me" }) })
    const star = await screen.findByRole("button", { name: "Favourite Star me" })
    m.stub.external([...m.stub.docs.keys()][0], (d) => { d.status = "ready" })
    fireEvent.click(star)
    await waitFor(() => expect(m.stub.docs.values().next().value!.favourite).toBe(true))
    expect(m.seen.filter((s) => s.method === "PATCH").map((s) => s.body.base_version)).toEqual([1, 2])
  })

  it("renames from the keyboard, with the version it was read at, and returns focus", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Old name" }) })
    const open = await screen.findByRole("button", { name: "Rename Old name" })
    open.focus()
    fireEvent.click(open)
    const input = screen.getByLabelText("New title for Old name") as HTMLInputElement
    fireEvent.change(input, { target: { value: "  New name  " } })
    fireEvent.submit(input.closest("form")!)
    expect(await screen.findByRole("link", { name: "New name" })).toBeTruthy()
    expect(m.seen.find((s) => s.method === "PATCH")!.body).toEqual({ base_version: 1, title: "New name" })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename New name" })))
  })

  it("duplicates with an Idempotency-Key and shows the copy", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Original" }) })
    fireEvent.click(await screen.findByRole("button", { name: "Duplicate Original" }))
    expect(await screen.findByText("Original copy")).toBeTruthy()
    const call = m.seen.find((s) => s.path.endsWith("/duplicate"))!
    expect(call.headers["idempotency-key"]).toMatch(/\S/)
    expect(call.body.base_version).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Original" }))
    await waitFor(() => expect(m.stub.docs.size).toBe(3))
    const keys = m.seen.filter((s) => s.path.endsWith("/duplicate")).map((s) => s.headers["idempotency-key"])
    expect(new Set(keys).size).toBe(2) // a second copy is a new thing
  })

  it("moves to the bin without a dialog, announces it, and moves focus to the next row", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => names(3, "Row").forEach((t) => s.seed(USER, { title: t })) })
    await waitFor(() => expect(rows().length).toBe(3))
    const [first] = titles()
    const bin = screen.getByRole("button", { name: `Move ${first} to the bin` })
    bin.focus()
    fireEvent.click(bin)
    await waitFor(() => expect(rows().length).toBe(2))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getAllByRole("status")[0].textContent).toContain(`${first} moved to the bin`)
    await waitFor(() => expect(rows()[0].contains(document.activeElement)).toBe(true))
  })

  it("focuses the heading when the last row goes away", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Only" }) })
    fireEvent.click(await screen.findByRole("button", { name: "Move Only to the bin" }))
    await screen.findByText("You have no documents yet")
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Documents", level: 2 })))
  })
})

describe("library: the bin", () => {
  it("offers permanent delete only in the bin, and only after a dialog that names the document", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "Live" }); s.seed(USER, { title: "Binned <b>one</b>", deleted: true }) } })
    await screen.findByText("Live")
    expect(screen.queryByRole("button", { name: /permanently/i })).toBeNull()
    expect(screen.queryByText(/Binned/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Bin" }))
    await screen.findByText("Binned <b>one</b>")
    expect(screen.queryByText("Live")).toBeNull()
    expect(screen.getByRole("button", { name: /restore binned/i })).toBeTruthy()
    const del = screen.getByRole("button", { name: /delete binned <b>one<\/b> permanently/i })
    del.focus()
    fireEvent.click(del)
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    expect(within(dialog).getByRole("heading").textContent).toBe("Delete “Binned <b>one</b>” for good?")
    expect(m.seen.some((s) => s.method === "DELETE")).toBe(false) // nothing yet
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" })) // the safe choice has focus
    fireEvent.keyDown(dialog, { key: "Escape" })
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(del))
    expect(m.seen.some((s) => s.method === "DELETE")).toBe(false)
  })

  it("keeps focus inside the dialog with Tab and Shift+Tab", async () => {
    mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Gone soon", deleted: true }) })
    fireEvent.click(await screen.findByRole("button", { name: "Bin" }))
    fireEvent.click(await screen.findByRole("button", { name: /delete gone soon permanently/i }))
    const dialog = await screen.findByRole("alertdialog")
    const cancel = within(dialog).getByRole("button", { name: "Cancel" })
    const confirm = within(dialog).getByRole("button", { name: "Delete for good" })
    confirm.focus()
    fireEvent.keyDown(confirm, { key: "Tab" })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(confirm)
  })

  it("deletes for good with the document's version, removes the row, and moves focus", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => { s.seed(USER, { title: "A bin", deleted: true }); s.seed(USER, { title: "B bin", deleted: true }) } })
    fireEvent.click(await screen.findByRole("button", { name: "Bin" }))
    await waitFor(() => expect(rows().length).toBe(2))
    const [first] = titles()
    fireEvent.click(screen.getByRole("button", { name: `Delete ${first} permanently` }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete for good" }))
    await waitFor(() => expect(rows().length).toBe(1))
    expect(m.stub.docs.size).toBe(1)
    const call = m.seen.find((s) => s.method === "DELETE")!
    expect(call.search).toBe("?base_version=1")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await waitFor(() => expect(rows()[0].contains(document.activeElement)).toBe(true))
  })

  it("restores from the bin", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Back", deleted: true }) })
    fireEvent.click(await screen.findByRole("button", { name: "Bin" }))
    fireEvent.click(await screen.findByRole("button", { name: "Restore Back" }))
    await screen.findByText("The bin is empty")
    expect([...m.stub.docs.values()][0].deleted_at).toBeNull()
  })

  it("says plainly when the server refuses a delete outside the bin, and refreshes the row", async () => {
    const m = mountApp(<DocumentsLibrary />, { setup: (s) => s.seed(USER, { title: "Was binned", deleted: true }) })
    fireEvent.click(await screen.findByRole("button", { name: "Bin" }))
    const del = await screen.findByRole("button", { name: /delete was binned permanently/i })
    // someone restored it elsewhere meanwhile
    const id = [...m.stub.docs.keys()][0]
    m.stub.external(id, (d) => { d.deleted_at = null })
    fireEvent.click(del)
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete for good" }))
    await waitFor(() => expect(screen.getAllByRole("status")[0].textContent).toMatch(/changed somewhere else|not in the bin/i))
    expect(m.stub.docs.size).toBe(1)
  })
})
