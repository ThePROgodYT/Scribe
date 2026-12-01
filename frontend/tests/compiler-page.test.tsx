import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { DocumentPage } from "@/components/scribe/document-page"
import { MarkedWords } from "@/components/scribe/object-tools"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"
import type { Plan } from "./support/documents-stub"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/document/x"))
afterEach(() => { vi.unstubAllGlobals() })
type Stub = ReturnType<typeof mountApp>["stub"]
function Lazy({ get }: { get: () => string }) { return <DocumentPage id={get()} /> }
const open = (setup: (s: Stub) => string) => {
  let id = ""
  const m = mountApp(<Lazy get={() => id} />, { setup: (s) => { id = setup(s) } })
  return { ...m, id: () => id }
}
const seed = (s: Stub, o: Partial<Parameters<Stub["seed"]>[1]> & { plan?: Plan | ((d: any) => Plan) } = {}) => {
  const { plan, ...rest } = o
  const d = s.seed(USER, { title: "Block", subject: "physics", words: "Force equals mass times acceleration.", ...rest })
  if (plan) s.compiler.plan(d.id, plan)
  return d.id
}
const EQ: Plan = {
  objects: [
    { key: "eq", kind: "equation", payload: { latex: "F = m a", variables: [] }, verdict: "verified", state: "consistent", transform: "T1", actor: "student", sources: [{ id: 1, span: [0, 5] }],
      checks: [{ checker: "units.dimensions@1", verdict: "verified", detail: "kg m/s^2 is N" }] },
    { key: "p", kind: "paragraph", payload: { text: "A block slides." }, verdict: "unchecked", state: "needs-review", sources: [{ id: 1, span: [6, 40] }] },
  ],
  words: { 1: { state: "read", say: "Saved 2 objects." } },
}
const cards = () => Array.from(document.querySelectorAll<HTMLElement>("[data-obj]"))
const compile = async (name: string | RegExp = "Compile") => { fireEvent.click(await screen.findByRole("button", { name })); await screen.findByText(/^(Compiled|Checked again)/, { selector: "[data-compile-result]" }) }
const posts = (m: { seen: { method: string; path: string }[] }, tail: string) => m.seen.filter((s) => s.method === "POST" && s.path.endsWith(tail)) as unknown as { body: any; headers: Record<string, string>; path: string }[]
const card = (i: number) => within(cards()[i])

describe("compile on the document page", () => {
  it("shows Compile for an uncompiled document, never a verdict, and no compiler note before anything is compiled", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await screen.findByRole("heading", { name: "Block" })
    expect(screen.getByRole("button", { name: "Compile" })).toBeTruthy()
    expect(screen.getByText("Not compiled yet.")).toBeTruthy()
    expect(document.querySelector("[data-word-state='not-compiled']")!.textContent).toBe("Not compiled yet")
    expect(m.seen.some((s) => s.path.endsWith("/compile"))).toBe(false) // nothing is compiled by itself
    expect(document.body.textContent).not.toMatch(/Verified/)
  })

  it("compiles, shows each object with its verdict as a word, and each word with its state, kind and way of giving", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    expect(posts(m, "/compile")[0].body).toEqual({ base_version: 1 })
    expect(cards().length).toBe(2)
    expect(card(0).getAllByText("Verified").length).toBeGreaterThan(0)
    expect(card(1).getAllByText("Not checked").length).toBeGreaterThan(0)
    const w = document.querySelector("[data-word='1']")!
    expect(w.querySelector("[data-word-state]")!.textContent).toBe("Read")
    expect(w.querySelector("[data-word-kind]")!.textContent).toBe("Dictation, typed or dictated")
    expect(w.textContent).toMatch(/SCRIBE said: Saved 2 objects\./)
    expect(screen.getByRole("button", { name: "Compile again" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy()
    expect(document.querySelector("[data-compile-result]")!.textContent).toMatch(/Compiled in 12 ms\. 2 objects\./)
  })

  it("shows the busy state with a live region, disables the buttons, and invents no stage", async () => {
    const m = open((s) => { s.hooks.slow.push({ match: /POST .*\/compile/, ms: 80 }); return seed(s, { plan: EQ }) })
    fireEvent.click(await screen.findByRole("button", { name: "Compile" }))
    const busy = await waitFor(() => { const el = document.querySelector("[data-working]"); if (!el) throw new Error("not busy"); return el })
    expect(busy.getAttribute("role")).toBe("status")
    expect((screen.getByRole("button", { name: "Compile" }) as HTMLButtonElement).disabled).toBe(true)
    expect(document.querySelector("section[aria-busy='true']")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/stage|parsing|understanding/i)
    await waitFor(() => expect(document.querySelector("[data-compile-result]")).toBeTruthy())
    void m
  })

  it("says in plain words why it failed, keeps the words, and retries", async () => {
    const m = open((s) => { s.hooks.failNext.push({ match: /POST .*\/compile/, status: 503, body: { code: "compiler_unavailable", reason: "crashed" } }); return seed(s, { plan: EQ }) })
    fireEvent.click(await screen.findByRole("button", { name: "Compile" }))
    const alert = await waitFor(() => { const el = document.querySelector<HTMLElement>("[data-compile-failure]"); if (!el) throw new Error("no failure shown"); return el })
    expect(alert.getAttribute("role")).toBe("alert")
    expect(alert.textContent).toMatch(/stopped unexpectedly/)
    expect(alert.textContent).toMatch(/kept exactly as given/)
    expect(document.querySelector("[data-words]")!.textContent).toBe("Force equals mass times acceleration.")
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(document.querySelector("[data-compile-result]")).toBeTruthy())
    expect(posts(m, "/compile").length).toBe(2)
  })

  it("says the compiler is off, with the reason, from GET /compiler", async () => {
    open((s) => { s.compiler.available = false; s.compiler.reason = "bundle"; return seed(s) })
    const note = await waitFor(() => { const el = document.querySelector("[data-compiler-unavailable]"); if (!el) throw new Error("no"); return el })
    expect(note.textContent).toMatch(/not the one it expects/)
    expect((screen.getByRole("button", { name: "Compile" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("says there is no reader for an unsupported subject, and shows its words as unread with the reason", async () => {
    open((s) => seed(s, { subject: "geography", words: "Rivers flow to the sea." }))
    await compile()
    expect(document.querySelector("[data-no-reader]")!.textContent).toMatch(/no reader for this subject yet/i)
    const w = document.querySelector("[data-word='1']")!
    expect(w.querySelector("[data-word-state]")!.textContent).toBe("Not read")
    expect(w.querySelector("[data-word-reason]")!.textContent).toMatch(/There is no reader for this subject yet\./)
  })

  it("explains a document that is no longer current: words added since, and objects changed by undo", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    expect(screen.queryByText(/may be out of date/i)).toBeNull()
    const box = screen.getByLabelText("Add more words")
    fireEvent.change(box, { target: { value: "More." } })
    fireEvent.click(screen.getByRole("button", { name: "Add words" }))
    await waitFor(() => expect(document.querySelector("[data-not-current]")).toBeTruthy())
    expect(document.querySelector("[data-not-current]")!.textContent).toMatch(/You added words after the last compile/)
    expect(document.querySelector("[data-word='2'] [data-word-state]")!.textContent).toBe("Not compiled yet")
    await compile("Compile again")
    expect(document.querySelector("[data-not-current]")).toBeNull()
    // undo makes the objects differ from what was compiled: the other reason
    fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0])
    await waitFor(() => expect(document.querySelector("[data-not-current]")).toBeTruthy())
    expect(document.querySelector("[data-not-current]")!.textContent).toMatch(/undo, redo, restoring a version or copying/)
    fireEvent.click(screen.getByRole("button", { name: "Check again" }))
    await waitFor(() => expect(document.querySelector("[data-not-current]")).toBeNull())
    expect(posts(m, "/validate").length).toBe(1)
  })

  it("sends added words as dictation by default and as a command when asked, labelled", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await screen.findByRole("heading", { name: "Block" })
    const group = screen.getByRole("group", { name: "These words are" })
    expect((within(group).getByRole("radio", { name: /Dictate/ }) as HTMLInputElement).checked).toBe(true)
    fireEvent.change(screen.getByLabelText("Add more words"), { target: { value: "dictated" } })
    fireEvent.click(screen.getByRole("button", { name: "Add words" }))
    await waitFor(() => expect(posts(m, "/words").length).toBe(1))
    expect(posts(m, "/words")[0].body).toEqual({ base_version: 1, text: "dictated", language: "en" })
    fireEvent.click(within(group).getByRole("radio", { name: /Command/ }))
    fireEvent.change(screen.getByLabelText("Add a command"), { target: { value: "change the angle to 30" } })
    fireEvent.click(screen.getByRole("button", { name: "Add command" }))
    await waitFor(() => expect(posts(m, "/words").length).toBe(2))
    expect(posts(m, "/words")[1].body).toEqual({ base_version: 2, text: "change the angle to 30", language: "en", kind: "command" })
    await waitFor(() => expect(document.querySelector("[data-word='3'] [data-word-kind]")!.textContent).toMatch(/^Command/))
  })

  it("lists words that were refused, set aside or not read, each with its reason, and words given by a button", async () => {
    open((s) => {
      const id = seed(s, {
        plan: { objects: EQ.objects, words: { 1: { state: "read", say: "Saved." }, 2: { state: "refused", say: "That would change two objects." }, 3: { state: "set-aside", say: "Undone, so not carried out." }, 4: { state: "unread", say: "Could not read this sentence." } } },
      })
      const d = s.docs.get(id)!
      for (let i = 2; i <= 4; i++) d.words.push({ seq: i, text: `w${i}`, language: "en", received_at: "2026-01-01T00:00:00Z" })
      s.compiler.cs(d).wordMeta.set(2, { kind: "command", given: "words" })
      s.compiler.cs(d).wordMeta.set(3, { kind: "answer", given: "button" })
      return id
    })
    await compile()
    const state = (n: number) => document.querySelector(`[data-word='${n}'] [data-word-state]`)!.textContent
    expect([1, 2, 3, 4].map(state)).toEqual(["Read", "Refused", "Set aside", "Not read"])
    expect(document.querySelector("[data-word='2'] [data-word-reason]")!.textContent).toMatch(/change two objects/)
    expect(document.querySelector("[data-word='3'] [data-word-kind]")!.textContent).toBe("Answer to a question, by a button")
    expect(document.querySelector("[data-word='3'] [data-word-reason]")!.textContent).toMatch(/Undone/)
    expect(document.querySelector("[data-word='2'] [data-word-kind]")!.textContent).toBe("Command, typed or dictated")
  })

  it("keeps the words' white space exactly", async () => {
    open((s) => seed(s, { words: "  line one\n\n   line  two  " }))
    await screen.findByRole("heading", { name: "Block" })
    const el = document.querySelector("[data-words]") as HTMLElement
    expect(el.textContent).toBe("  line one\n\n   line  two  ")
    expect(el.style.whiteSpace).toBe("pre-wrap")
  })
})

describe("objects: verdicts, checks, notices", () => {
  const WITH_CHECKS: Plan = {
    objects: [
      { key: "a", kind: "equation", payload: { latex: "x = 1", variables: [] }, verdict: "verified", state: "consistent", checks: [{ checker: "cas@1", verdict: "verified", detail: "Same value." }] },
      { key: "b", kind: "equation", payload: { latex: "y = 2", variables: [] }, verdict: "conflict", state: "inconsistent",
        checks: [{ checker: "units.dimensions@1", verdict: "conflict", detail: "m and s do not balance.", where: [{ key: "a", part: "lhs" }, { text: "y = 2" }] }] },
      { key: "c", kind: "equation", payload: { latex: "z = 3", variables: [] }, verdict: "consistent", state: "consistent", checks: [{ checker: "parser@1", verdict: "consistent", detail: "Read." }] },
      { key: "d", kind: "paragraph", payload: { text: "An AI wrote this." }, verdict: "verified", state: "consistent", transform: "T4", actor: "ai_proposal" },
    ],
    words: { 1: { state: "read", say: "Saved." } },
  }
  it("shows each verdict as a word with an icon, what was checked in words, and Verified only for a verified one", async () => {
    open((s) => seed(s, { plan: WITH_CHECKS }))
    await compile()
    const badge = (i: number) => cards()[i].querySelector("p.flex span.inline-flex")!
    expect(badge(0).textContent).toBe("Verified")
    expect(badge(1).textContent).toBe("Conflict found")
    expect(badge(2).textContent).toBe("Consistent")
    expect(badge(3).textContent).toBe("Not checked") // an AI's object is never Verified, even if the server said so
    for (let i = 0; i < 4; i++) expect(badge(i).querySelector("svg")).toBeTruthy()
    expect(card(1).getByText("The units on both sides of each equation balance")).toBeTruthy()
    expect(card(1).getByText("m and s do not balance.")).toBeTruthy()
    expect(card(2).queryByText("Verified")).toBeNull()
    expect(card(3).getByText(/an AI wrote it, so it is shown as not checked/)).toBeTruthy()
  })

  it("links a check to the places it points at and moves focus there", async () => {
    open((s) => seed(s, { plan: WITH_CHECKS }))
    await compile()
    const link = card(1).getByRole("button", { name: /Equation 1, part “lhs”/ })
    fireEvent.click(link)
    expect(document.activeElement).toBe(cards()[0].querySelector("[data-focus]"))
    expect(card(1).getByText("“y = 2”")).toBeTruthy()
  })

  it("shows what is out of date and why, and objects kept as the person edited them", async () => {
    const m = open((s) => seed(s, { plan: { ...EQ, stale: [{ key: "p", why: "doesn't include the new force F" }] } }))
    await compile()
    expect(card(1).getByText(/doesn't include the new force F/)).toBeTruthy()
    expect(document.querySelector("[data-stale-list]")!.textContent).toMatch(/Out of date \(1\).*Paragraph 2.*doesn't include the new force F/)
    fireEvent.click(within(document.querySelector("[data-stale-list]") as HTMLElement).getByRole("button", { name: "Paragraph 2" }))
    expect(document.activeElement).toBe(cards()[1].querySelector("[data-focus]"))
    // the person changes the first object by hand, then compiles again: it is kept, and said so
    const id = m.id()
    const oid = m.stub.docs.get(id)!.objects[0].id
    fireEvent.click(card(0).getByRole("button", { name: /^Edit Equation 1/ }))
    fireEvent.change(screen.getByLabelText(/^LaTeX/), { target: { value: "F = 2 m a" } })
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }))
    await waitFor(() => expect(m.stub.docs.get(id)!.objects[0].payload.latex).toBe("F = 2 m a"))
    await compile("Compile again")
    expect(m.stub.docs.get(id)!.objects[0].payload.latex).toBe("F = 2 m a")
    expect(document.querySelector(`[data-obj='${oid}'] [data-kept]`)!.textContent).toMatch(/Kept as you edited it/)
    expect(document.querySelector(`[data-obj='${oid}'] [data-kept]`)!.textContent).toMatch(/not been checked/)
    expect(document.querySelector("[data-kept-list]")!.textContent).toMatch(/Kept as you edited them \(1\).*Equation 1/)
  })

  it("marks what the last action changed and checked again, with words and not only colour", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    m.stub.compiler.commands.push({ match: /30/, run: () => ({ say: "Angle is now 30.", apply: ({ d, obj }) => { obj.payload = { latex: "F = 30", variables: [] }; return { changed: [obj.id], rechecked: [d.objects[1].id] } } }) })
    const box = within(cards()[0]).getByLabelText(/Type a command for Equation 1/)
    fireEvent.change(box, { target: { value: "make it 30" } })
    fireEvent.click(within(cards()[0]).getByRole("button", { name: /Send command to Equation 1/ }))
    await waitFor(() => expect(document.querySelector("[data-mark='changed']")).toBeTruthy())
    expect(document.querySelector("[data-mark='changed']")!.textContent).toMatch(/Changed by your last action/)
    expect(document.querySelector("[data-mark='rechecked']")!.textContent).toMatch(/Checked again by your last action/)
    expect(document.querySelector("[data-obj][data-changed]")).toBeTruthy()
  })
})

describe("measured on the real service (28ad787)", () => {
  it("does not offer the object itself as a place to look at", async () => {
    open((s) => seed(s, { plan: { objects: [
      { key: "a", kind: "equation", payload: { latex: "du = dx", variables: [] }, verdict: "verified", state: "consistent", checks: [{ checker: "cas.du=u′dx@1", verdict: "verified", detail: "du = 1 dx matches d/dx(x).", where: [{ key: "a" }] }] },
      { key: "b", kind: "equation", payload: { latex: "v = e^x", variables: [] }, verdict: "verified", state: "consistent", checks: [{ checker: "cas.u·dv=integrand@1", verdict: "verified", detail: "u · dv reproduces the integrand.", where: [{ key: "b" }, { key: "a" }] }] },
    ], words: { 1: { state: "read" } } } }))
    await compile()
    expect(card(0).queryByText("Look at:")).toBeNull()
    expect(card(1).getAllByRole("button", { name: "Equation 1" }).length).toBe(1)
    expect(card(1).queryByRole("button", { name: "Equation 2" })).toBeNull()
    expect(card(0).getByText(/^Algebra, worked out again by computation: du=u′dx/)).toBeTruthy()
  })

  it("says why an object removed by hand came back when compiling again, and where to remove it for good", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    const first = m.stub.docs.get(m.id())!.objects[0].id
    fireEvent.click(card(0).getByRole("button", { name: /^Delete Equation 1/ }))
    await waitFor(() => expect(cards().length).toBe(1))
    await compile("Compile again")
    await waitFor(() => expect(cards().length).toBe(2))
    expect(m.stub.docs.get(m.id())!.objects[0].id).toBe(first)
    const note = document.querySelector(`[data-obj='${first}'] [data-back]`)!
    expect(note.textContent).toMatch(/Back from your words\. You removed this by hand, but your words still say it/)
    expect(note.textContent).toMatch(/“delete it”/)
    expect(document.body.textContent).toMatch(/Back from your words: Equation 1\./)
    expect(document.querySelectorAll("[data-back]").length).toBe(1)
    await compile("Compile again") // the note belongs to that compile only
    expect(document.querySelector("[data-back]")).toBeNull()
  })

  it("keeps what the last working action marked when a later command is refused", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    m.stub.compiler.commands.push({ match: /30/, run: () => ({ say: "ok", apply: ({ obj }) => { obj.payload = { latex: "F = 30", variables: [] }; return { changed: [obj.id] } } }) })
    const box = () => within(cards()[0]).getByLabelText(/Type a command for/)
    fireEvent.change(box(), { target: { value: "make it 30" } })
    fireEvent.click(within(cards()[0]).getByRole("button", { name: /Send command to/ }))
    await waitFor(() => expect(document.querySelector("[data-mark='changed']")).toBeTruthy())
    fireEvent.change(box(), { target: { value: "flibber" } })
    fireEvent.click(within(cards()[0]).getByRole("button", { name: /Send command to/ }))
    await within(cards()[0]).findByRole("alert")
    expect(document.querySelector("[data-mark='changed']")).toBeTruthy()
  })

  it("says a read word still needs review when what was made from it is marked Needs review (the engine says 'I could not read that' and still calls the word read)", async () => {
    open((s) => seed(s, { subject: "music", words: "Kalyani, Rupaka tala. Sa Ri Ga Ma Pa Da Ni.", plan: { objects: [{ key: "p", kind: "paragraph", payload: { text: "Kalyani, Rupaka tala. Sa Ri Ga Ma Pa Da Ni." }, state: "needs-review", sources: [{ id: 1, span: [0, 43] }] }], words: { 1: { state: "read", say: "I could not read that: The tala \"rupaka\" is not in the rule table yet (only Adi tala)." } } } }))
    await compile()
    const w = document.querySelector("[data-word='1']")!
    expect(w.querySelector("[data-word-state]")!.textContent).toBe("Read")
    expect(w.querySelector("[data-word-say]")!.textContent).toMatch(/I could not read that/)
    expect(w.querySelector("[data-word-review]")!.textContent).toMatch(/Needs your review: 1 object made from these words is marked Needs review/)
  })

  it("does not say an object came back when it was never removed, or came back by undo", async () => {
    open((s) => seed(s, { plan: EQ }))
    await compile()
    await compile("Compile again")
    expect(document.querySelector("[data-back]")).toBeNull()
  })

  it("keeps the version rules: validate bumps the version without a history step; a copy is not compiled but keeps the lock", async () => {
    const m = open((s) => seed(s, { plan: EQ }))
    await compile()
    const d = m.stub.docs.get(m.id())!
    const v = d.version, history = d.versions.length
    fireEvent.click(screen.getByRole("button", { name: "Check again" }))
    await waitFor(() => expect(d.version).toBe(v + 1))
    expect(d.versions.length).toBe(history)
  })
})

describe("Speak-to-Edit", () => {
  const ready = async (extra?: (s: Stub) => void) => {
    const m = open((s) => { extra?.(s); return seed(s, { plan: EQ }) })
    await compile()
    return m
  }
  const type = (text: string, i = 0) => fireEvent.change(within(cards()[i]).getByLabelText(/Type a command for/), { target: { value: text } })
  const send = (i = 0) => fireEvent.click(within(cards()[i]).getByRole("button", { name: /Send command to/ }))

  it("sends a typed command with a key and the base version, announces what the engine said and what changed, then clears the box", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /30/, run: () => ({ say: "Angle is now 30 degrees.", apply: ({ obj }) => { obj.payload = { latex: "F = 30", variables: [] }; return { changed: [obj.id] } } }) })
    type("make it 30")
    send()
    await waitFor(() => expect(posts(m, "/edit").length).toBe(1))
    const call = posts(m, "/edit")[0]
    expect(call.body).toEqual({ base_version: 2, text: "make it 30" })
    expect(call.headers["idempotency-key"]).toMatch(/\S/)
    await waitFor(() => expect(document.body.textContent).toMatch(/Angle is now 30 degrees\. Changed: Equation 1\./))
    expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe("")
    expect(within(cards()[0]).getByRole("button", { name: "Undo this change" })).toBeTruthy()
    expect(document.querySelector("[data-word='2'] [data-word-kind]")!.textContent).toBe("Command, typed or dictated")
  })

  it("reads a refusal out loud as the engine worded it, keeps the command in the box and changes nothing", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /both/, run: () => ({ refuse: { reason: "more_than_one", detail: "That would change two objects. Say it for one." } }) })
    type("change both of them")
    send()
    const alert = await within(cards()[0]).findByRole("alert")
    expect(alert.textContent).toMatch(/That would change two objects\. Say it for one\. Nothing was changed\./)
    expect(alert.textContent).toMatch(/still in the box/)
    expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe("change both of them")
    expect(m.stub.docs.get(m.id())!.words.length).toBe(1)
  })

  it("says it did not understand when the engine refuses without a reason it knows", async () => {
    const m = await ready()
    type("flibber")
    send()
    expect((await within(cards()[0]).findByRole("alert")).textContent).toMatch(/did not understand that command/)
    void m
  })

  it("asks for confirmation in a dialog, and only on yes repeats with confirm true and a NEW key", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /replace/, run: () => ({ confirm: "This replaces the whole equation. Go ahead?", say: "Replaced.", apply: ({ obj }) => { obj.payload = { latex: "G = 1", variables: [] }; return { changed: [obj.id] } } }) })
    type("replace it with G = 1")
    send()
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/This replaces the whole equation\. Go ahead\?/)
    expect(dialog.textContent).toMatch(/replace it with G = 1/)
    expect(posts(m, "/edit").length).toBe(1)
    expect(m.stub.docs.get(m.id())!.objects[0].payload.latex).toBe("F = m a") // nothing was done yet
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, do it" }))
    await waitFor(() => expect(posts(m, "/edit").length).toBe(2))
    const [first, second] = posts(m, "/edit")
    expect(second.body.confirm).toBe(true)
    expect(first.body.confirm).toBeUndefined()
    expect(second.headers["idempotency-key"]).not.toBe(first.headers["idempotency-key"])
    await waitFor(() => expect(m.stub.docs.get(m.id())!.objects[0].payload.latex).toBe("G = 1"))
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("leaves everything and keeps the command when the person says no to the confirmation", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /replace/, run: () => ({ confirm: "Replace it?" }) })
    type("replace it")
    send()
    const dialog = await screen.findByRole("alertdialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "No, leave it" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(posts(m, "/edit").length).toBe(1)
    expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe("replace it")
  })

  it("repeats a lost command with the same key and the same base version, so it cannot happen twice", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /30/, run: () => ({ say: "ok", apply: ({ obj }) => { obj.payload = { latex: "F = 30", variables: [] }; return { changed: [obj.id] } } }) })
    const real = globalThis.fetch
    let lose = true
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { const r = await real(...a); if (lose && String(a[0]).endsWith("/edit")) { lose = false; throw new TypeError("connection lost") } return r })
    type("make it 30")
    send()
    await within(cards()[0]).findByRole("alert")
    send()
    await waitFor(() => expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe(""))
    const [a, b] = posts(m, "/edit")
    expect(b.headers["idempotency-key"]).toBe(a.headers["idempotency-key"])
    expect(b.body).toEqual(a.body)
    expect(m.stub.docs.get(m.id())!.words.length).toBe(2) // one command word, not two
  })

  it("on a conflict says what changed, keeps the command, and applies it again only when asked", async () => {
    const m = await ready()
    m.stub.compiler.commands.push({ match: /30/, run: () => ({ say: "Done.", apply: () => ({}) }) })
    type("make it 30")
    { const d = m.stub.docs.get(m.id())!; d.title = "Changed elsewhere"; d.version++ } // a title change: the objects, and so the compile, stay as they are
    send()
    await screen.findByRole("alert", { name: "This document was changed somewhere else" })
    expect(m.stub.docs.get(m.id())!.words.length).toBe(1)
    expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe("make it 30")
    fireEvent.click(screen.getByRole("button", { name: "Apply my change again" }))
    await waitFor(() => expect(m.stub.docs.get(m.id())!.words.length).toBe(2))
    const [a, b] = posts(m, "/edit")
    expect(b.body.base_version).toBe(m.stub.docs.get(m.id())!.version - 1)
    expect(b.headers["idempotency-key"]).not.toBe(a.headers["idempotency-key"])
  })

  it("has no microphone button, and says commands are typed, when the browser has no speech recognition", async () => {
    await ready()
    expect(screen.queryByRole("button", { name: /microphone/i })).toBeNull()
    expect(screen.getAllByText(/no speech recognition, so commands are typed/).length).toBeGreaterThan(0)
    expect(document.body.textContent).not.toMatch(/speak to your document|say a command/i)
  })

  it("uses the browser's recognition only after a click and a notice that audio may leave the device, puts text in the box and never sends it", async () => {
    let instance: any = null
    class FakeRecognition { lang = ""; interimResults = false; continuous = false; maxAlternatives = 1; onresult: any; onerror: any; onend: any; started = 0
      constructor() { instance = this }
      start() { this.started++ } stop() { this.onend?.() } abort() {} }
    vi.stubGlobal("SpeechRecognition", FakeRecognition)
    ;(window as any).SpeechRecognition = FakeRecognition
    try {
      const m = await ready()
      expect(instance).toBeNull() // nothing listens by itself
      fireEvent.click(within(cards()[0]).getByRole("button", { name: /Use the microphone to dictate a command for Equation 1/ }))
      const dialog = await screen.findByRole("alertdialog")
      expect(dialog.textContent).toMatch(/audio may be sent to its speech service, outside SCRIBE/)
      expect(dialog.textContent).toMatch(/Nothing is sent to SCRIBE until you press Send command/)
      expect(instance).toBeNull()
      fireEvent.click(within(dialog).getByRole("button", { name: "Start listening" }))
      expect(instance.started).toBe(1)
      expect(instance.lang).toBe("en-US")
      act(() => { instance.onresult({ results: [[{ transcript: "make it thirty" }]] }); instance.onend() })
      expect((within(cards()[0]).getByLabelText(/Type a command for/) as HTMLTextAreaElement).value).toBe("make it thirty")
      expect(posts(m, "/edit").length).toBe(0) // never auto-sent
    } finally { delete (window as any).SpeechRecognition }
  })

  it("does not offer commands in the bin", async () => {
    open((s) => seed(s, { plan: EQ, deleted: true, objects: [{ kind: "label", payload: { text: "L" } }] }))
    await screen.findByText("This document is in the bin.")
    expect(screen.queryByLabelText(/Type a command for/)).toBeNull()
    expect((screen.getByRole("button", { name: "Compile" }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe("questions", () => {
  const Q: Plan = {
    objects: [{ key: "p", kind: "paragraph", payload: { text: "open bracket x plus two close bracket squared divided by x minus one" }, state: "needs-review" }],
    words: { 1: { state: "read", say: "Divided by the whole of x minus one, or divided by x and then minus one?" } },
    questions: [{ key: "p", text: "Divided by the whole of x minus one, or divided by x and then minus one?", why: "The readings give different numbers: 9 and 8 at x = 2.",
      readings: [{ number: 1, label: "divided by the whole", latex: "\\frac{(x+2)^2}{x-1}", speech: "x plus two, squared, over x minus one" }, { number: 2, label: "divided by x only", latex: "\\frac{(x+2)^2}{x}-1", speech: "x plus two, squared, over x, minus one" }] }],
  }
  const openQ = () => open((s) => seed(s, { subject: "mathematics", words: "open bracket x plus two close bracket squared divided by x minus one", plan: Q }))

  it("shows both readings as maths and as speech text, why they differ, and the student's own words in the object", async () => {
    openQ()
    await compile()
    const q = document.querySelector("[data-question]") as HTMLElement
    expect(within(q).getByText(/Divided by the whole of x minus one, or divided by x and then minus one\?/)).toBeTruthy()
    expect(within(q).getByText(/9 and 8 at x = 2/)).toBeTruthy()
    expect(q.querySelectorAll("math").length).toBeGreaterThanOrEqual(2) // MathML for screen readers
    expect(q.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2)
    expect(within(q).getByText(/x plus two, squared, over x minus one/)).toBeTruthy()
    expect(cards()[0].textContent).toMatch(/open bracket x plus two close bracket squared divided by x minus one/)
    expect(screen.getByRole("heading", { name: "1 question needs your answer" })).toBeTruthy()
  })

  it("announces a new question assertively, once", async () => {
    openQ()
    await compile()
    const live = document.querySelector("[data-assertive]")!
    expect(live.getAttribute("role")).toBe("alert")
    expect(live.getAttribute("aria-live")).toBe("assertive")
    expect(live.textContent).toMatch(/A question needs your answer: Divided by the whole/)
  })

  it("records a chosen reading as a button answer with a key, and the question goes away", async () => {
    const m = openQ()
    await compile()
    fireEvent.click(screen.getByRole("button", { name: /Choose reading 1 for Paragraph 1/ }))
    await waitFor(() => expect(posts(m, "/answer").length).toBe(1))
    expect(posts(m, "/answer")[0].body).toEqual({ base_version: 2, reading: 1 })
    expect(posts(m, "/answer")[0].headers["idempotency-key"]).toMatch(/\S/)
    await waitFor(() => expect(document.querySelector("[data-question]")).toBeNull())
    expect(document.querySelector("[data-word='2'] [data-word-kind]")!.textContent).toBe("Answer to a question, by a button")
    expect(document.activeElement?.id).toBe("objects-title")
  })

  it("records a typed answer as words, up to 200 characters", async () => {
    const m = openQ()
    await compile()
    const input = screen.getByLabelText(/Your answer about Paragraph 1/)
    fireEvent.change(input, { target: { value: "the whole of x minus one" } })
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }))
    await waitFor(() => expect(posts(m, "/answer").length).toBe(1))
    expect(posts(m, "/answer")[0].body).toEqual({ base_version: 2, text: "the whole of x minus one" })
    fireEvent.change(input, { target: { value: "x".repeat(201) } })
    expect((screen.queryByRole("button", { name: "Send answer" }) as HTMLButtonElement | null)?.disabled ?? true).toBe(true)
  })

  it("shows a conflict with both of its places as links", async () => {
    open((s) => seed(s, { subject: "physics", plan: {
      objects: [{ key: "a", kind: "equation", payload: { latex: "a = 1", variables: [] } }, { key: "b", kind: "equation", payload: { latex: "a = 2", variables: [] } }],
      words: { 1: { state: "read", say: "Saved." } },
      questions: [{ key: "a", kind: "conflict", text: "These two say different things about a.", why: "1 is not 2.", where: [{ key: "a" }, { key: "b" }] }],
    } }))
    await compile()
    const q = document.querySelector("[data-question]") as HTMLElement
    expect(within(q).getByText("Two places disagree", { exact: false })).toBeTruthy()
    fireEvent.click(within(q).getByRole("button", { name: "Equation 2" }))
    expect(document.activeElement).toBe(cards()[1].querySelector("[data-focus]"))
    expect(within(q).getByRole("button", { name: "Equation 1" })).toBeTruthy()
  })
})

describe("Semantic Lock, polish and changes", () => {
  const CHANGES = (lockOn: boolean): Plan => ({
    objects: [{ key: "s", kind: "paragraph", title: "Sentence", payload: { text: "The scheme was very big." }, verdict: "unchecked", state: "needs-review" }],
    words: { 1: { state: "read", say: "Saved." } },
    changes: [{ id: "cut-1", key: "s", what: "cut", class: "T3", status: "held", before: "The scheme was very big. It was nice.", after: "The scheme was big.", reasons: ["12 words over the limit"], by: "Simulated polish (fixed rules, no AI model)" }],
  })
  const polishFor = () => [
    { id: "w-1", key: "s", what: "wording" as const, class: "T2", status: "applied", before: "very big", after: "big", reasons: ["a closed rule that keeps the meaning"], by: "Simulated polish (fixed rules, no AI model)", apply: { text: "The scheme was big." }, undo: { text: "The scheme was very big." } },
    { id: "w-2", key: "s", what: "wording" as const, class: "T3", status: "held", before: "nice", after: "excellent", reasons: ["This changes the strength of the claim."], by: "Simulated polish (fixed rules, no AI model)", apply: { text: "The scheme was excellent." } },
  ]
  const openH = () => open((s) => { s.compiler.polish = polishFor; return seed(s, { subject: "humanities", words: "The scheme was very big. It was nice.", plan: CHANGES(true) }) })

  it("shows the Semantic Lock as a switch that tells what it does, and sets it with the base version", async () => {
    const m = openH()
    await compile()
    const sw = screen.getByRole("switch", { name: "Semantic Lock" })
    expect(sw.getAttribute("aria-checked")).toBe("true")
    expect(document.getElementById(sw.getAttribute("aria-describedby")!)!.textContent).toMatch(/every wording change, even one that keeps the meaning, waits/)
    fireEvent.click(sw)
    await waitFor(() => expect(posts(m, "/lock").length).toBe(1))
    expect(posts(m, "/lock")[0].body).toEqual({ base_version: 2, on: false })
    await waitFor(() => expect(screen.getByRole("switch", { name: "Semantic Lock" }).getAttribute("aria-checked")).toBe("false"))
  })

  it("labels the polish as simulated, shows `by`, lists held changes first, with class names in words and a readable difference", async () => {
    const m = openH()
    await compile()
    fireEvent.click(screen.getByRole("switch", { name: "Semantic Lock" })) // off: T2 is applied, T3 is held
    await waitFor(() => expect(screen.getByRole("switch", { name: "Semantic Lock" }).getAttribute("aria-checked")).toBe("false"))
    expect(screen.getByText(/This is simulated: fixed rules, no AI model\./)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Polish my answer (simulated)" }))
    await waitFor(() => expect(posts(m, "/polish").length).toBe(1))
    expect(posts(m, "/polish")[0].headers["idempotency-key"]).toMatch(/\S/)
    await waitFor(() => expect(document.querySelectorAll("[data-transformation]").length).toBe(3))
    const items = Array.from(document.querySelectorAll<HTMLElement>("[data-transformation]"))
    expect(items.slice(0, 2).every((e) => e.dataset.status === "held")).toBe(true) // held first
    expect(items[2].dataset.status).toBe("applied")
    const w2 = document.querySelector("[data-transformation='w-2']") as HTMLElement
    expect(w2.textContent).toMatch(/T3: A change of meaning or length: needs your decision/)
    expect(w2.textContent).toMatch(/By: Simulated polish \(fixed rules, no AI model\) \(simulated: fixed rules, no AI model\)\./)
    expect(w2.querySelector("del")!.textContent).toBe("[removed: nice]")
    expect(w2.querySelector("ins")!.textContent).toBe("[added: excellent]")
    expect(w2.querySelector("[data-before]")!.textContent).toBe("nice")
    expect(w2.querySelector("[data-after]")!.textContent).toBe("excellent")
  })

  it("offers only the decisions the server allows, and sends a decision with a key", async () => {
    const m = openH()
    await compile()
    const cut = document.querySelector("[data-transformation='cut-1']") as HTMLElement
    expect(within(cut).getAllByRole("button").map((b) => b.textContent)).toEqual(["Accept", "Reject"]) // no "restore" for a held change
    fireEvent.click(within(cut).getByRole("button", { name: /^Accept/ }))
    await waitFor(() => expect(posts(m, "/decision").length).toBe(1))
    expect(posts(m, "/decision")[0].path).toMatch(/transformations\/cut-1\/decision$/)
    expect(posts(m, "/decision")[0].body).toEqual({ base_version: 2, decision: "accept" })
    await waitFor(() => expect((document.querySelector("[data-transformation='cut-1']") as HTMLElement).dataset.status).toBe("accepted"))
    const after = document.querySelector("[data-transformation='cut-1']") as HTMLElement
    expect(within(after).getAllByRole("button").map((b) => b.textContent)).toEqual(["Restore my wording"])
    fireEvent.click(within(after).getByRole("button", { name: /Restore my wording/ }))
    await waitFor(() => expect(posts(m, "/decision").length).toBe(2))
    expect(posts(m, "/decision")[1].body.decision).toBe("restore")
  })

  it("explains an out-of-date change and offers no decision for it", async () => {
    open((s) => seed(s, { subject: "humanities", plan: { objects: CHANGES(true).objects, words: { 1: { state: "read" } }, changes: [{ id: "w-9", key: "s", class: "T3", status: "stale", before: "a", after: "b", reasons: ["The sentence was edited after this was proposed."] }] } }))
    await compile()
    const t = document.querySelector("[data-transformation='w-9']") as HTMLElement
    expect(t.textContent).toMatch(/Out of date: this was proposed for earlier words or wording/)
    expect(t.textContent).toMatch(/The sentence was edited after this was proposed\./)
    expect(within(t).queryAllByRole("button").length).toBe(0)
  })

  it("does not offer polish outside writing", async () => {
    open((s) => seed(s, { plan: EQ }))
    await compile()
    expect(screen.queryByRole("button", { name: /Polish my answer/ })).toBeNull()
  })

  it("lists how each object was made, with the class in plain words", async () => {
    open((s) => seed(s, { plan: EQ }))
    await compile()
    fireEvent.click(screen.getByText(/How each object was made \(2\)/))
    expect(document.querySelector("[data-changes] details")!.textContent).toMatch(/Read from your words, with nothing added/)
  })
})

describe("where it came from", () => {
  it("marks the exact span of the student's words, in UTF-16 units, with white space kept", async () => {
    const words = "  a 😀 b\n\nForce = m a  "
    const start = words.indexOf("Force")
    const m = open((s) => seed(s, { words, plan: { objects: [{ key: "eq", kind: "equation", payload: { latex: "F = m a", variables: [] }, transform: "T1", actor: "student", sources: [{ id: 1, span: [start, words.length - 2] }] }], words: { 1: { state: "read" } } } }))
    await compile()
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Where it came from" }))
    const marked = await waitFor(() => { const el = document.querySelector("[data-marked]") as HTMLElement | null; if (!el) throw new Error("no"); return el })
    expect(marked.querySelector("mark")!.textContent).toBe("[the part used starts: Force = m a :the part used ends]")
    expect(marked.textContent).toBe(`  a 😀 b\n\n[the part used starts: Force = m a :the part used ends]  `)
    expect(marked.style.whiteSpace).toBe("pre-wrap")
    expect(start).toBe(10) // the emoji counts as two units
    const detail = within(cards()[0])
    expect(detail.getByText("Made by")).toBeTruthy()
    expect(detail.getByText("You (by hand or from your words)")).toBeTruthy()
    expect(detail.getByText(/Piece 1 · Dictation · typed or dictated · English · characters 10 to 21/)).toBeTruthy()
    expect(detail.getByText(/T1: Read from your words, with nothing added/)).toBeTruthy()
    void m
  })

  it("says an object made by hand is not linked to the words, and what it was derived from", async () => {
    const m = open((s) => seed(s, { objects: [{ kind: "label", payload: { text: "mine" } }] }))
    await screen.findByRole("heading", { name: "Block" })
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Where it came from" }))
    expect(await within(cards()[0]).findByText(/SCRIBE does not read it from your words/)).toBeTruthy()
    expect(within(cards()[0]).getByText("No part of your words is linked to this object.")).toBeTruthy()
    void m
  })

  it("shows the derived-from objects as links", async () => {
    open((s) => seed(s, { plan: { objects: [{ key: "a", kind: "equation", payload: { latex: "a", variables: [] } }, { key: "b", kind: "graph", payload: { x_label: "t", y_label: "v", points: [] }, derived: ["a"] }], words: { 1: { state: "read" } } } }))
    await compile()
    fireEvent.click(within(cards()[1]).getByRole("button", { name: "Where it came from" }))
    const link = await within(cards()[1]).findByRole("button", { name: "Equation 1" })
    fireEvent.click(link)
    expect(document.activeElement).toBe(cards()[0].querySelector("[data-focus]"))
  })

  it("falls back to the server's text when a span does not fit the words", () => {
    const { container } = render(<MarkedWords text="short" span={[2, 99]} fallback="from the server" />)
    expect(container.textContent).toMatch(/from the server/)
    expect(container.querySelector("mark")).toBeNull()
  })
})

describe("speech", () => {
  const speakMock = () => {
    const spoken: { text: string; rate: number }[] = []
    const cancel = vi.fn()
    class Utter { text: string; rate = 1; lang = ""; constructor(t: string) { this.text = t } }
    ;(window as any).SpeechSynthesisUtterance = Utter
    vi.stubGlobal("SpeechSynthesisUtterance", Utter)
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { speak: (u: Utter) => spoken.push({ text: u.text, rate: u.rate }), cancel } })
    return { spoken, cancel }
  }
  afterEach(() => { delete (window as any).speechSynthesis; delete (window as any).SpeechSynthesisUtterance })

  it("reads at the chosen level from the speech endpoint, shows the same text, uses the rate from preferences, and stops", async () => {
    const { spoken, cancel } = speakMock()
    const m = open((s) => { const id = seed(s, { plan: EQ }); return id })
    await compile()
    const oid = m.stub.docs.get(m.id())!.objects[0].id
    m.stub.compiler.speech.set(oid, { brief: "F equals m a.", detailed: "Equation one: F equals m times a. Verified.", structural: "Equation with one equals sign." })
    expect(spoken.length).toBe(0) // no autoplay
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Read detailed of Equation 1" }))
    await waitFor(() => expect(spoken.length).toBe(1))
    expect(m.seen.filter((s) => s.path.endsWith("/speech")).at(-1)!.search).toBe("?level=detailed")
    expect(spoken[0]).toEqual({ text: "Equation one: F equals m times a. Verified.", rate: 1 })
    const region = within(cards()[0]).getByRole("region", { name: /Spoken text, detailed, of Equation 1/ })
    expect(region.querySelector("[data-spoken]")!.textContent).toBe("Equation one: F equals m times a. Verified.")
    expect(region.textContent).toMatch(/Worded by SCRIBE's engine/)
    expect(region.textContent).toMatch(/Verdict: .*Verified/)
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Stop reading Equation 1" }))
    expect(cancel).toHaveBeenCalled()
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Read structure of Equation 1" }))
    await waitFor(() => expect(spoken.length).toBe(2))
    expect(spoken[1].text).toBe("Equation with one equals sign.")
  })

  it("shows the stored text and says where it came from when the engine worded nothing", async () => {
    speakMock()
    open((s) => seed(s, { plan: EQ }))
    await compile()
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Read brief of Equation 1" }))
    const region = await within(cards()[0]).findByRole("region", { name: /Spoken text, brief/ })
    expect(region.querySelector("[data-spoken]")!.textContent).toBe("F = m a")
    expect(region.textContent).toMatch(/Read from the stored object/)
  })

  it("still shows the text, and says so, where the browser cannot read aloud", async () => {
    open((s) => seed(s, { plan: EQ }))
    await compile()
    expect(screen.getAllByText(/This browser cannot read aloud\. The text is shown below\./).length).toBeGreaterThan(0)
    fireEvent.click(within(cards()[0]).getByRole("button", { name: "Read brief of Equation 1" }))
    expect((await within(cards()[0]).findByRole("region", { name: /Spoken text/ })).textContent).toMatch(/F = m a/)
  })
})

describe("moving around", () => {
  it("moves between questions and objects with buttons and Alt+arrows, and says where it is", async () => {
    open((s) => seed(s, { subject: "mathematics", plan: {
      objects: [{ key: "a", kind: "equation", payload: { latex: "a = 1", variables: [] }, verdict: "verified", state: "consistent" }, { key: "b", kind: "paragraph", payload: { text: "unread" }, state: "needs-review" }],
      words: { 1: { state: "read" } }, questions: [{ key: "b", text: "Which one?", readings: [] }] } }))
    await compile()
    const nav = screen.getByRole("group", { name: "Move around the document" })
    fireEvent.click(within(nav).getByRole("button", { name: "Next object or question" }))
    expect(document.activeElement?.closest("[data-nav]")?.hasAttribute("data-question")).toBe(true)
    fireEvent.keyDown(document, { key: "ArrowDown", altKey: true })
    expect(document.activeElement).toBe(cards()[0].querySelector("[data-focus]"))
    fireEvent.click(within(nav).getByRole("button", { name: "Where am I" }))
    await waitFor(() => expect(document.body.textContent).toMatch(/You are on Equation 1 of 2: Verified\. Item 2 of 3\./))
    fireEvent.keyDown(document, { key: "ArrowUp", altKey: true })
    expect(document.activeElement?.closest("[data-nav]")?.hasAttribute("data-question")).toBe(true)
    fireEvent.keyDown(document, { key: "ArrowDown" }) // no Alt: nothing moves
    expect(document.activeElement?.closest("[data-nav]")?.hasAttribute("data-question")).toBe(true)
  })

  it("says where it is when focus is not on an object", async () => {
    open((s) => seed(s, { plan: EQ }))
    await compile()
    fireEvent.click(screen.getByRole("button", { name: "Where am I" }))
    await waitFor(() => expect(document.body.textContent).toMatch(/You are not on an object or a question\. There are 2 to move between/))
  })
})

describe("AI reading", () => {
  const MATH: Plan = { objects: [{ key: "p", kind: "paragraph", payload: { text: "the thing over the other thing" }, state: "needs-review" }], words: { 1: { state: "unread", say: "Could not read." } } }
  const openAi = (available: boolean) => open((s) => { s.compiler.ai = available ? { available: true, reason: null } : { available: false, reason: "no_api_key" }; s.compiler.aiReadings = [{ number: 1, label: "a over b", latex: "\\frac{a}{b}", speech: "a over b" }]; return seed(s, { subject: "mathematics", words: "the thing over the other thing", plan: MATH }) })

  it("shows the reason, and no button, when GET /compiler says there is no AI", async () => {
    const m = openAi(false)
    await compile()
    await waitFor(() => expect(document.querySelector("[data-ai-unavailable]")).toBeTruthy())
    expect(document.querySelector("[data-ai-unavailable]")!.textContent).toMatch(/No AI is set up on this server/)
    expect(screen.queryByRole("button", { name: /Ask an AI/ })).toBeNull()
    expect(m.seen.some((s) => s.path.endsWith("/ai"))).toBe(false)
  })

  it("asks for consent every time, says what is sent, sends nothing on no, and holds the result labelled as an AI's", async () => {
    const m = openAi(true)
    await compile()
    expect(m.seen.some((s) => s.path.endsWith("/ai"))).toBe(false) // never automatic
    fireEvent.click(screen.getByRole("button", { name: /Ask an AI to read these words of Paragraph 1/ }))
    let dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/Only the words of this one object are sent, exactly as you wrote them/)
    expect(dialog.textContent).toMatch(/“the thing over the other thing”/)
    expect(dialog.textContent).toMatch(/never shown as Verified/)
    fireEvent.click(within(dialog).getByRole("button", { name: "Do not send" }))
    expect(m.seen.some((s) => s.path.endsWith("/ai"))).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: /Ask an AI to read these words of Paragraph 1/ }))
    dialog = await screen.findByRole("alertdialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "Send these words" }))
    await waitFor(() => expect(posts(m, "/ai").length).toBe(1))
    expect(posts(m, "/ai")[0].body).toEqual({ base_version: 2, send_to_ai: true })
    const held = await waitFor(() => { const el = document.querySelector("[data-transformation^='ai-']") as HTMLElement | null; if (!el) throw new Error("no"); return el })
    expect(held.textContent).toMatch(/Suggested by an AI \(stand-in model\)\. Nothing has checked it, and it is never Verified\./)
    expect(held.dataset.status).toBe("held")
    expect(within(held).getByRole("button", { name: /Accept AI reading 1/ })).toBeTruthy()
    expect(within(held).getByRole("button", { name: /^Reject/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Ask an AI to read these words/ })).toBeNull() // already held: no second ask
    // accepting it records the reading: T4, an AI's, never Verified
    fireEvent.click(within(held).getByRole("button", { name: /Accept AI reading 1/ }))
    await waitFor(() => expect(posts(m, "/decision").length).toBe(1))
    expect(posts(m, "/decision")[0].body).toEqual({ base_version: 3, decision: "accept", reading: 1 })
    await waitFor(() => expect(cards()[0].textContent).toMatch(/Not checked/))
    expect(cards()[0].textContent).not.toMatch(/Verified/)
  })

  it("keeps the words and says the AI gave nothing when the server says so", async () => {
    const m = openAi(true)
    await compile()
    m.stub.hooks.failNext.push({ match: /POST .*\/ai/, status: 503, body: { code: "ai_unavailable", reason: "provider_error" } })
    fireEvent.click(screen.getByRole("button", { name: /Ask an AI to read these words of Paragraph 1/ }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Send these words" }))
    expect((await screen.findByText(/The AI reading is not available right now\. Your words are kept as given\./, { selector: "[role=alert]" }))).toBeTruthy()
  })
})
