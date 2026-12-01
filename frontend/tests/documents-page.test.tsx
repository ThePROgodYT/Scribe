import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { DocumentPage } from "@/components/scribe/document-page"
import { describeChanges } from "@/lib/documents/diff"
import { readPayload, validationWords, provenanceWords } from "@/lib/documents/objects"
import { getDraft, draftKey } from "@/lib/draft-store"
import { resetNav, nav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/document/x"))
type Stub = ReturnType<typeof mountApp>["stub"]
const open = (setup: (s: Stub) => string, extra: Parameters<typeof mountApp>[1] = {}) => {
  let id = ""
  const m = mountApp(<Lazy get={() => id} />, { ...extra, setup: (s) => { id = setup(s) } })
  return { ...m, id: () => id }
}
function Lazy({ get }: { get: () => string }) { return <DocumentPage id={get()} /> }
const objectCards = () => document.querySelectorAll<HTMLElement>("[data-obj]")
const seeded = (s: Stub, extra: Partial<Parameters<Stub["seed"]>[1]> = {}) => s.seed(USER, { title: "Projectile", words: "x = 1", ...extra }).id

describe("document page: states", () => {
  it("makes no request for an id this API could not have made, and says not found", async () => {
    const m = open(() => "no-such-document")
    expect(await screen.findByRole("heading", { name: "Document not found" })).toBeTruthy()
    expect(m.seen.filter((s) => s.path.startsWith("/api/v1/documents")).length).toBe(0)
  })

  it("says the same for an id that exists for someone else as for one that does not exist", async () => {
    const other = open((s) => s.seed("22222222-2222-4222-8222-000000000002", { title: "Secret of someone else" }).id)
    await screen.findByRole("heading", { name: "Document not found" })
    const textOther = document.body.textContent
    expect(textOther).not.toContain("Secret of someone else")
    expect(other.seen.some((s) => s.path.includes("/documents/"))).toBe(true)
    document.body.innerHTML = ""
    open(() => "00000000-0000-4000-8000-0000000000ff")
    await screen.findByRole("heading", { name: "Document not found" })
    expect(document.body.textContent).toBe(textOther)
  })

  it("shows loading, then the real document, never a sample", async () => {
    open((s) => seeded(s))
    expect(await screen.findByText(/loading the document/i)).toBeTruthy()
    expect(await screen.findByRole("heading", { name: "Projectile", level: 2 })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/local sample|Sample data/i)
  })

  it("says the server cannot be reached and offers to try again", async () => {
    const m = open((s) => { s.hooks.failNext.push({ match: /GET \/api\/v1\/documents\/0/, status: 503 }); return seeded(s) })
    expect(await screen.findByText(/document could not be loaded/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /try again/i }))
    expect(await screen.findByRole("heading", { name: "Projectile" })).toBeTruthy()
    expect(m.seen.filter((s) => s.method === "GET" && /documents\/0[^/]*$/.test(s.path)).length).toBe(2) // the document itself: M14 adds reads of /compilation and /transformations
  })

  it("shows a document in the bin read-only, with restore and delete for good, and no edit controls", async () => {
    const m = open((s) => seeded(s, { deleted: true, objects: [{ kind: "label", payload: { text: "L" } }] }))
    expect(await screen.findByText("This document is in the bin.")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Delete for good" })).toBeTruthy()
    expect((screen.getByRole("button", { name: "Add object" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole("button", { name: /^Edit /i })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Rename/i })).toBeNull()
    expect(screen.queryByLabelText("Add more words")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Restore" }))
    await waitFor(() => expect(screen.queryByText("This document is in the bin.")).toBeNull())
    expect(m.seen.find((s) => s.path.endsWith("/restore"))!.body).toEqual({ base_version: 1 })
  })

  it("deletes for good only after the dialog, then goes back to the library", async () => {
    const m = open((s) => seeded(s, { deleted: true }))
    fireEvent.click(await screen.findByRole("button", { name: "Delete for good" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toContain("Projectile")
    expect(m.seen.some((s) => s.method === "DELETE")).toBe(false)
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete for good" }))
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/app/documents"))
    expect(m.stub.docs.size).toBe(0)
  })
})

describe("document page: what is shown", () => {
  it("shows the original words exactly: spaces, line breaks, case, and markup as text", async () => {
    const words = "  Two  spaces\n\n\tIndented <b>bold</b> & <script>alert(1)</script>\nTRAILING   "
    open((s) => seeded(s, { words }))
    await screen.findByRole("heading", { name: "Projectile" })
    const box = document.querySelector("[data-words]") as HTMLElement
    expect(box.textContent).toBe(words)
    expect(box.style.whiteSpace).toBe("pre-wrap")
    expect(box.querySelector("b")).toBeNull()
    expect(document.querySelector("script")).toBeNull()
  })

  it("draws an equation with KaTeX and MathML, and keeps the LaTeX as text", async () => {
    open((s) => seeded(s, { objects: [{ kind: "equation", payload: { latex: "x^2 + y^2 = r^2", variables: [{ symbol: "r", meaning: "radius", unit: "m" }] } }] }))
    await screen.findByRole("heading", { name: "Projectile" })
    expect(document.querySelector("math")).toBeTruthy()
    expect(document.querySelector(".katex")).toBeTruthy()
    expect(screen.getByText("x^2 + y^2 = r^2", { selector: "code" })).toBeTruthy()
    expect(screen.getByText("radius (m)")).toBeTruthy()
  })

  it("never injects markup from any object, title, description or spoken name", async () => {
    const evil = "<img src=x onerror=alert(1)>"
    open((s) => seeded(s, { title: evil, objects: [
      { kind: "paragraph", payload: { text: evil }, title: evil },
      { kind: "heading", payload: { text: evil, level: 1 } },
      { kind: "list", payload: { ordered: true, items: [evil] } },
      { kind: "code", payload: { language: evil, code: `${evil}\n  indented` } },
      { kind: "label", payload: { text: evil } },
      { kind: "diagram", payload: { labels: [evil] } },
      { kind: "music", payload: { notation: evil, text: evil } },
      { kind: "graph", payload: { x_label: evil, y_label: evil, points: [{ x: 1, y: 2 }] } },
      { kind: "equation", payload: { latex: "\\href{javascript:alert(1)}{x}\\htmlClass{evil}{y}" } },
    ] }))
    await screen.findAllByText(evil, { exact: false })
    expect(document.querySelector("img")).toBeNull()
    expect(document.querySelector("a[href^='javascript']")).toBeNull()
    expect(document.querySelector(".evil")).toBeNull()
    expect(document.querySelector("[onerror]")).toBeNull()
  })

  it("shows an unknown kind or a malformed payload as plain text, and does not offer to edit it", async () => {
    open((s) => {
      const id = seeded(s, { objects: [{ kind: "paragraph", payload: { text: 42 } }, { kind: "hologram", payload: { b: "<i>x</i>" } }, { kind: "list", payload: "not an object" }] })
      return id
    })
    await screen.findByRole("heading", { name: "Projectile" })
    expect(screen.getAllByText(/shown as plain text/i).length).toBe(3)
    expect(document.querySelector("i")).toBeNull()
    expect(screen.getAllByText(/"b": "<i>x<\/i>"/).length).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: /^Edit Paragraph 1/ }))
    expect(screen.getByText(/cannot be edited here/i)).toBeTruthy()
  })

  it("says Not validated unless the server says otherwise, and never invents a verdict", async () => {
    const m = open((s) => seeded(s, { objects: [{ kind: "label", payload: { text: "A" } }, { kind: "label", payload: { text: "B" } }] }))
    await screen.findByRole("heading", { name: "Projectile" })
    expect(screen.getAllByText("Not validated").length).toBe(2)
    expect(screen.getAllByText("No check has been run on this object.").length).toBe(2)
    expect(screen.getAllByText("Entered by you.").length).toBe(2)
    expect(screen.getAllByText("Not classified.").length).toBe(2)
    expect(document.body.textContent).not.toMatch(/verified|consistent/i)
    void m
    expect(validationWords({ validation: { state: "wat", verdict: "<b>", checks: [] } }).headline).toBe("Not validated")
    expect(validationWords({ validation: { state: "consistent", verdict: "verified", checks: [{ checker: "units", verdict: "verified", detail: "ok" }] } })).toMatchObject({ headline: "Consistent", detail: "Checker verdict: Verified." })
    expect(provenanceWords({ provenance: { transform: "T2", actor: "ai_proposal", sources: [{ id: 1, span: [0, 5] }] } }, [{ seq: 1, text: "hello world" }]).join(" ")).toMatch(/Proposed by an AI. Not checked.*Transform class T2.*“hello”/)
    expect(provenanceWords({ provenance: { transform: null, actor: "student", sources: [{ id: 9, span: [0, 5] }] } }, [{ seq: 1, text: "hi" }])[2]).toBe("Linked to your words, piece 9, characters 0 to 5.")
  })

  it("reads each kind's payload and rejects what is not that shape", () => {
    expect(readPayload("heading", { text: "H", level: 2 })).toMatchObject({ level: 2 })
    expect(readPayload("heading", { text: "H", level: 9 })).toBeNull()
    expect(readPayload("graph", { x_label: "", y_label: "", points: [{ x: 1, y: NaN }] })).toBeNull()
    expect(readPayload("equation", { latex: "x", variables: [{ symbol: 1 }] })).toBeNull()
    expect(readPayload("toString", { text: "x" })).toBeNull()
    expect(readPayload("__proto__", {})).toBeNull()
  })
})

describe("document page: writes", () => {
  it("adds an object with base_version and an Idempotency-Key, and keeps them the same when it is retried", async () => {
    const m = open((s) => seeded(s))
    fireEvent.click(await screen.findByRole("button", { name: "Add object" }))
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "  Lines\n  kept  " } })
    m.stub.hooks.failNext.push({ match: /POST \/api\/v1\/documents\/.*\/objects/, status: 503 })
    fireEvent.click(document.querySelector("form[aria-label='Add an object'] button[type=submit]")!)
    await screen.findAllByText(/did not happen/i)
    expect((screen.getByLabelText("Text") as HTMLTextAreaElement).value).toBe("  Lines\n  kept  ") // still there
    fireEvent.click(document.querySelector("form[aria-label='Add an object'] button[type=submit]")!)
    await waitFor(() => expect(objectCards().length).toBe(1))
    const posts = m.seen.filter((s) => s.method === "POST" && s.path.endsWith("/objects"))
    expect(posts.length).toBe(2)
    expect(posts[0].headers["idempotency-key"]).toBe(posts[1].headers["idempotency-key"])
    expect(posts[0].body.base_version).toBe(1)
    expect(posts[1].body).toEqual(posts[0].body)
    expect(posts[1].body.payload).toEqual({ text: "  Lines\n  kept  " })
    expect(m.stub.docs.values().next().value!.objects.length).toBe(1)
  })

  it("a retry whose first try actually succeeded does not add a second object", async () => {
    const m = open((s) => seeded(s))
    fireEvent.click(await screen.findByRole("button", { name: "Add object" }))
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "once" } })
    // the server takes it, but the answer is lost
    const real = globalThis.fetch
    let lose = true
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { const r = await real(...a); if (lose && String(a[0]).endsWith("/objects")) { lose = false; throw new TypeError("connection lost") } return r })
    fireEvent.click(document.querySelector("form[aria-label='Add an object'] button[type=submit]")!)
    await screen.findAllByText(/did not happen/i)
    fireEvent.click(document.querySelector("form[aria-label='Add an object'] button[type=submit]")!)
    await waitFor(() => expect(objectCards().length).toBe(1))
    expect(m.stub.docs.values().next().value!.objects.length).toBe(1)
  })

  it("adds words exactly as typed, with a key, and keeps them on screen and in memory until saved", async () => {
    const m = open((s) => seeded(s))
    const box = (await screen.findByLabelText("Add more words")) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "  more\nwords  " } })
    expect(getDraft(draftKey("u1", `doc:${m.id()}:words`))).toEqual({ value: "  more\nwords  " })
    fireEvent.click(screen.getByRole("button", { name: "Add words" }))
    await waitFor(() => expect(document.querySelectorAll("[data-words]").length).toBe(2))
    const post = m.seen.find((s) => s.path.endsWith("/words"))!
    expect(post.body).toEqual({ base_version: 1, text: "  more\nwords  ", language: "en" })
    expect(post.headers["idempotency-key"]).toMatch(/\S/)
    expect(document.querySelectorAll("[data-words]")[1].textContent).toBe("  more\nwords  ")
    expect((screen.getByLabelText("Add more words") as HTMLTextAreaElement).value).toBe("")
    expect(getDraft(draftKey("u1", `doc:${m.id()}:words`))).toEqual({})
  })

  it("edits an object with the document's version and shows what the server kept", async () => {
    const m = open((s) => seeded(s, { objects: [{ kind: "paragraph", payload: { text: "before" } }] }))
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Paragraph 1/ }))
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "after" } })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(await screen.findByText("after")).toBeTruthy()
    const patch = m.seen.find((s) => s.method === "PATCH" && s.path.includes("/objects/"))!
    expect(patch.body).toMatchObject({ base_version: 1, payload: { text: "after" } })
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector("[data-edit]")))
  })

  it("deletes an object, says undo is available, and moves focus on", async () => {
    const m = open((s) => seeded(s, { objects: [{ kind: "label", payload: { text: "One" } }, { kind: "label", payload: { text: "Two" } }] }))
    await screen.findByRole("heading", { name: "Projectile" })
    fireEvent.click(screen.getByRole("button", { name: /^Delete Label 1/ }))
    await waitFor(() => expect(objectCards().length).toBe(1))
    expect(screen.getAllByRole("status")[0].textContent).toMatch(/deleted label 1.*undo is available/i)
    expect(m.seen.find((s) => s.method === "DELETE")!.search).toBe("?base_version=1")
    await waitFor(() => expect(objectCards()[0].contains(document.activeElement)).toBe(true))
  })

  it("reorders from the keyboard, serialised: two quick moves use two successive versions, and focus stays on the button", async () => {
    const m = open((s) => seeded(s, { objects: [{ kind: "label", payload: { text: "A" } }, { kind: "label", payload: { text: "B" } }, { kind: "label", payload: { text: "C" } }] }))
    await screen.findByRole("heading", { name: "Projectile" })
    const down = () => screen.getByRole("button", { name: /^Move Label 1 down/ })
    expect((screen.getByRole("button", { name: /^Move Label 1 up/ }) as HTMLButtonElement).disabled).toBe(true)
    down().focus()
    fireEvent.keyDown(down(), { key: "Enter" })
    fireEvent.click(down())
    fireEvent.click(screen.getByRole("button", { name: /^Move Label 1 down/ }))
    await waitFor(() => expect(m.seen.filter((s) => s.path.endsWith("/objects/order")).length).toBe(2))
    const orders = m.seen.filter((s) => s.path.endsWith("/objects/order"))
    expect(orders.map((o) => o.body.base_version)).toEqual([1, 2])
    await waitFor(() => expect(m.stub.docs.values().next().value!.version).toBe(3))
    const texts = [...m.stub.docs.values().next().value!.objects].map((o: { payload: { text: string } }) => o.payload.text)
    expect(texts).toEqual(["B", "C", "A"])
    expect(screen.queryByText(/changed somewhere else/i)).toBeNull()
    await waitFor(() => expect(screen.getAllByRole("status")[0].textContent).toMatch(/is now in place \d of 3/))
  })

  it("keeps focus on the same move button after a move", async () => {
    open((s) => seeded(s, { objects: [{ kind: "label", payload: { text: "A" } }, { kind: "label", payload: { text: "B" } }] }))
    await screen.findByRole("heading", { name: "Projectile" })
    const btn = screen.getByRole("button", { name: /^Move Label 1 down/ })
    btn.focus()
    fireEvent.click(btn)
    await waitFor(() => expect(screen.getAllByRole("status")[0].textContent).toMatch(/place 2 of 2/))
    // the last place: down is now disabled, so focus moves to the object itself, never to the page body
    await waitFor(() => expect(document.activeElement && document.activeElement !== document.body).toBe(true))
    expect(document.querySelector("[data-obj]:last-child")!.contains(document.activeElement)).toBe(true)
  })

  it("renames, favourites and bins the document with its version", async () => {
    const m = open((s) => seeded(s))
    fireEvent.click(await screen.findByRole("button", { name: "Rename Projectile" }))
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } })
    fireEvent.submit(screen.getByLabelText("Title").closest("form")!)
    await screen.findByRole("heading", { name: "Renamed" })
    fireEvent.click(screen.getByRole("button", { name: "Favourite" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Favourite" }).getAttribute("aria-pressed")).toBe("true"))
    fireEvent.click(screen.getByRole("button", { name: "Move to the bin" }))
    await screen.findByText("This document is in the bin.")
    expect(m.seen.filter((s) => s.method !== "GET").map((s) => s.body.base_version)).toEqual([1, 2, 3])
  })
})

describe("document page: undo, redo and versions", () => {
  it("enables undo and redo only when the server says they can be used", async () => {
    const m = open((s) => seeded(s))
    await screen.findByRole("heading", { name: "Projectile" })
    const undo = () => screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement
    const redo = () => screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement
    expect([undo().disabled, redo().disabled]).toEqual([true, true])
    expect(screen.getByText(/nothing to undo/i)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Add object" }))
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "x" } })
    fireEvent.click(document.querySelector("form[aria-label='Add an object'] button[type=submit]")!)
    await waitFor(() => expect(objectCards().length).toBe(1))
    expect([undo().disabled, redo().disabled]).toEqual([false, true])
    fireEvent.click(undo())
    await waitFor(() => expect(objectCards().length).toBe(0))
    expect([undo().disabled, redo().disabled]).toEqual([true, false])
    fireEvent.click(redo())
    await waitFor(() => expect(objectCards().length).toBe(1))
    expect(m.seen.find((s) => s.path.endsWith("/undo"))!.body.base_version).toBe(2)
    expect(m.seen.find((s) => s.path.endsWith("/redo"))!.body.base_version).toBe(3)
  })

  it("explains what undo does not cover", async () => {
    open((s) => seeded(s))
    expect(await screen.findByText(/cover the objects only/i)).toBeTruthy()
  })

  it("lists versions, views one read-only, and restores one with the document's version", async () => {
    const m = open((s) => {
      const id = seeded(s, { objects: [{ kind: "label", payload: { text: "First" } }] })
      s.external(id, (d) => { d.objects[0].payload = { text: "Second" } })
      return id
    })
    await screen.findByRole("heading", { name: "Projectile" })
    fireEvent.click(screen.getByRole("button", { name: "Versions" }))
    const list = await screen.findByRole("region", { name: "Versions" })
    await waitFor(() => expect(within(list).getAllByRole("listitem").length).toBe(2))
    fireEvent.click(within(list).getByRole("button", { name: "View version 1" }))
    const view = await screen.findByRole("region", { name: "Version 1, read only" })
    expect(within(view).getByText("First")).toBeTruthy()
    fireEvent.click(within(list).getByRole("button", { name: "Restore version 1" }))
    await waitFor(() => expect(screen.getAllByText("First").length).toBeGreaterThan(0))
    expect(m.seen.find((s) => s.path.endsWith("/versions/1/restore"))!.body).toEqual({ base_version: 2 })
    expect(((await within(list).findByRole("button", { name: /Restore version 3/ })) as HTMLButtonElement).disabled).toBe(true) // the one that is now
  })
})

describe("document page: conflicts", () => {
  it("shows what changed, does not overwrite, and applies the change again only on request", async () => {
    const m = open((s) => seeded(s, { objects: [{ kind: "paragraph", payload: { text: "mine-before" } }] }))
    fireEvent.click(await screen.findByRole("button", { name: /^Edit Paragraph 1/ }))
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "my edit" } })
    // another tab changes the same object first
    const id = m.id()
    m.stub.external(id, (d) => { d.objects[0].payload = { text: "their edit" }; d.title = "Their title" })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    const alert = await screen.findByRole("alert", { name: /changed somewhere else/i })
    expect(alert.textContent).toMatch(/version 2/i)
    expect(alert.textContent).toMatch(/Their title/)
    expect(alert.textContent).toMatch(/1 object was changed/)
    expect(m.stub.docs.get(id)!.objects[0].payload).toEqual({ text: "their edit" }) // nothing overwritten
    expect(screen.getByText("Their title", { selector: "h2" })).toBeTruthy() // the page shows what the document holds now
    expect((screen.getByLabelText("Text") as HTMLTextAreaElement).value).toBe("my edit") // and my words are still there
    fireEvent.click(within(alert).getByRole("button", { name: "Apply my change again" }))
    await waitFor(() => expect(m.stub.docs.get(id)!.objects[0].payload).toEqual({ text: "my edit" }))
    const patches = m.seen.filter((s) => s.method === "PATCH" && s.path.includes("/objects/"))
    expect(patches.map((p) => p.body.base_version)).toEqual([1, 2])
    expect(screen.queryByRole("alert", { name: /changed somewhere else/i })).toBeNull()
  })

  it("can leave the document as it is now", async () => {
    const m = open((s) => seeded(s))
    fireEvent.click(await screen.findByRole("button", { name: "Favourite" }))
    await waitFor(() => expect(screen.getByRole("button", { name: "Favourite" }).getAttribute("aria-pressed")).toBe("true"))
    m.stub.external(m.id(), (d) => { d.title = "Changed elsewhere" })
    fireEvent.click(screen.getByRole("button", { name: "Move to the bin" }))
    const alert = await screen.findByRole("alert", { name: /changed somewhere else/i })
    fireEvent.click(within(alert).getByRole("button", { name: "Leave it as it is now" }))
    expect(screen.queryByRole("alert", { name: /changed somewhere else/i })).toBeNull()
    expect(m.stub.docs.get(m.id())!.deleted_at).toBeNull()
  })

  it("describes changes in words", () => {
    const base = { id: "a", title: "T", subject: "physics", language: "en", status: "draft", favourite: false, mode: "practice", excerpt: "", object_count: 0, version: 1, created_at: "", updated_at: "", deleted_at: null, words: [], objects: [], history: { number: 1, can_undo: false, can_redo: false } }
    const obj = (id: string, text: string) => ({ id, kind: "label", title: "", description: "", payload: { text }, spoken_names: [], position: 1, provenance: { transform: null, actor: "student", sources: [] }, validation: { state: "not-validated", verdict: "unchecked", checks: [] } })
    const out = describeChanges({ ...base, objects: [obj("1", "a"), obj("2", "b")] }, { ...base, title: "U", favourite: true, objects: [obj("2", "b2"), obj("3", "c")] })
    expect(out).toEqual(expect.arrayContaining(["Title: “T” is now “U”.", "It is now a favourite.", "1 object was added.", "1 object was deleted.", "1 object was changed."]))
    expect(describeChanges({ ...base, objects: [obj("1", "a"), obj("2", "b")] }, { ...base, objects: [obj("2", "b"), obj("1", "a")] })).toEqual(["The order of the objects changed."])
  })
})

describe("document page: session and unsaved words", () => {
  it("brings back unsaved words for the same person after the session ended, and shows them to nobody else", async () => {
    const ID = "00000000-0000-4000-8000-0000000000c1"
    const first = mountApp(<DocumentPage id={ID} />, { userId: "u-ada", setup: (s) => s.seed(USER, { id: ID, title: "Projectile" }) })
    fireEvent.change((await screen.findByLabelText("Add more words")) as HTMLTextAreaElement, { target: { value: "  unsaved thoughts  " } })
    first.view.unmount() // the session ended: the page is gone
    const again = mountApp(<DocumentPage id={ID} />, { userId: "u-ada", setup: (s) => s.seed(USER, { id: ID, title: "Projectile" }) })
    expect(((await screen.findByLabelText("Add more words")) as HTMLTextAreaElement).value).toBe("  unsaved thoughts  ")
    expect(screen.getByText(/earlier unsaved words are back/i)).toBeTruthy()
    again.view.unmount()
    mountApp(<DocumentPage id={ID} />, { userId: "u-grace", setup: (s) => s.seed(USER, { id: ID, title: "Projectile" }) })
    expect(((await screen.findByLabelText("Add more words")) as HTMLTextAreaElement).value).toBe("")
  })

  it("ends up at the sign-in page when the token is refused mid-edit, with the typed words kept for that person", async () => {
    const m = open((s) => seeded(s), { userId: "u-ada" })
    const id = m.id()
    fireEvent.change((await screen.findByLabelText("Add more words")) as HTMLTextAreaElement, { target: { value: "half written" } })
    m.stub.users.clear() // the server no longer knows the token
    fireEvent.click(screen.getByRole("button", { name: "Add words" }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalled())
    expect(String(nav.replace.mock.calls[0][0])).toContain("/sign-in")
    expect(getDraft(draftKey("u-ada", `doc:${id}:words`))).toEqual({ value: "half written" })
    expect(getDraft(draftKey("someone-else", `doc:${id}:words`))).toEqual({})
  })

  it("asks before the tab is closed while words are unsaved, and not otherwise", async () => {
    open((s) => seeded(s))
    const box = (await screen.findByLabelText("Add more words")) as HTMLTextAreaElement
    const fire = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented }
    expect(fire()).toBe(false)
    fireEvent.change(box, { target: { value: "typing" } })
    await waitFor(() => expect(fire()).toBe(true))
    fireEvent.change(box, { target: { value: "" } })
    await waitFor(() => expect(fire()).toBe(false))
  })

  it("opens a dialog instead of leaving by an in-app link while words are unsaved", async () => {
    open((s) => seeded(s))
    fireEvent.change((await screen.findByLabelText("Add more words")) as HTMLTextAreaElement, { target: { value: "typing" } })
    const back = screen.getByRole("link", { name: "Back to documents" })
    await act(async () => { fireEvent.click(back) })
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/words that are not saved/)
    fireEvent.click(within(dialog).getByRole("button", { name: "Stay" }))
    expect(nav.push).not.toHaveBeenCalled()
    fireEvent.click(back)
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Leave" }))
    expect(nav.push).toHaveBeenCalledWith("/app/documents")
  })
})
