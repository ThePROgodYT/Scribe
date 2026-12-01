import { beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { OralDefence } from "@/components/scribe/oral-defence"
import { resetNav } from "./helpers"
import { USER, mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
beforeEach(() => resetNav("/app/oral-defence"))

type Env = ReturnType<typeof mountApp>
type Opts = { subject?: string; compiled?: boolean; setup?: (e: { stub: Env["stub"]; practice: Env["practice"]; id: string }) => void }
function open(o: Opts = {}) {
  let id = ""
  const m = mountApp(<OralDefence />, {
    setup: (stub, practice) => {
      id = stub.seed(USER, { title: "Block on a slope", subject: o.subject ?? "physics", words: "A block slides down a rough slope." }).id
      if (o.compiled !== false) practice.markCompiled(id)
      o.setup?.({ stub, practice, id })
    },
  })
  return { ...m, id: () => id }
}
const choose = async (title = "Block on a slope") => {
  const select = await screen.findByLabelText("Document")
  await screen.findByRole("option", { name: new RegExp(title) })
  fireEvent.change(select, { target: { value: (select.querySelector(`option:not([value=""])`) as HTMLOptionElement).value } })
}
const start = async () => { await choose(); fireEvent.click(screen.getByRole("button", { name: "Start a practice session" })); return screen.findByRole("heading", { name: /Practice session on/ }) }
const answerCalls = (m: Env) => m.seen.filter((s) => s.method === "POST" && /\/answers$/.test(s.path))
const box = (n: number) => screen.getAllByLabelText(/Your answer, in your own words|Answer this question again/)[n] as HTMLTextAreaElement
const send = (n = 0) => fireEvent.click(screen.getAllByRole("button", { name: "Send this answer" })[n])

describe("oral defence: what the page says before anything is asked", () => {
  it("is labelled Experimental, gives the service's own label, and has no sample, score or grade", async () => {
    open()
    await screen.findByLabelText("Document")
    expect(document.querySelector("[data-experimental]")!.textContent).toBe("Experimental")
    expect(document.querySelector("[data-service-label]")!.textContent).toBe("Experimental and rule-based: patterns of English words are compared with your answer. It is not a grade, and a point it does not find may still be there.")
    const text = document.body.textContent!
    expect(text).toMatch(/There is no score and no pass or fail/)
    expect(text).not.toMatch(/Frontend demonstration|sample|predefined|Standard|Guided|Advanced|\d+\s?%|Session complete|Understanding indicators/i)
    expect(document.querySelector("[role=progressbar], meter, progress")).toBeNull()
    expect(text).toMatch(/Nothing from a session goes into your knowledge graph unless you choose to keep one answer/)
  })

  it("says in words when oral defence is not available on the server", async () => {
    open({ setup: ({ practice }) => { practice.available = false; practice.reason = "no_node" } })
    expect((await screen.findByText(/Oral defence is not available on this server right now/)).textContent).toMatch(/no engine to compile with/)
    expect(screen.queryByLabelText("Document")).toBeNull()
  })

  it("does not offer a start for a subject without questions, and says why", async () => {
    open({ subject: "chemistry" })
    await choose()
    expect(document.querySelector("[data-no-rules]")!.textContent).toMatch(/no questions for Chemistry yet/)
    expect((screen.getByRole("button", { name: "Start a practice session" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("says compile first, in words, and links to the document", async () => {
    const m = open({ compiled: false })
    await choose()
    fireEvent.click(screen.getByRole("button", { name: "Start a practice session" }))
    const refused = await waitFor(() => { const r = document.querySelector("[data-refused]"); expect(r).toBeTruthy(); return r as HTMLElement })
    expect(refused.getAttribute("data-refused")).toBe("compile_first")
    expect(refused.textContent).toMatch(/Compile this document first\. Oral defence asks only about what SCRIBE has read from your words\./)
    expect(within(refused).getByRole("link", { name: /Open the document and compile it/ }).getAttribute("href")).toBe(`/app/document/${m.id()}`)
  })

  it("says nothing raises a question, and lists what was left out and why", async () => {
    open({ setup: ({ practice }) => { practice.questions = () => [] } })
    await choose()
    fireEvent.click(screen.getByRole("button", { name: "Start a practice session" }))
    const refused = await waitFor(() => { const r = document.querySelector("[data-refused]"); expect(r).toBeTruthy(); return r as HTMLElement })
    expect(refused.getAttribute("data-refused")).toBe("no_questions")
    expect(refused.textContent).toMatch(/Nothing in this document raises a question that oral defence can ask yet/)
    expect(refused.textContent).toMatch(/Not asked, and why.*friction in this document is not read yet/)
  })
})

describe("oral defence: a session", () => {
  it("starts with the document's version, shows the questions and what was left out, and no points before an answer", async () => {
    const m = open()
    await start()
    const starts = m.seen.filter((s) => s.method === "POST" && /\/defence$/.test(s.path))
    expect(starts.length).toBe(1)
    expect(starts[0].body).toEqual({ base_version: 1 })
    expect(starts[0].headers["idempotency-key"]).toBeTruthy()
    expect(screen.getAllByRole("listitem").filter((li) => li.hasAttribute("data-question")).length).toBe(2)
    expect(document.body.textContent).toMatch(/Question 1 of 2 · Friction · Explain: say why/)
    expect(document.body.textContent).toMatch(/Asked because: Your document has a force of friction/)
    expect(document.querySelector("[data-feedback]")).toBeNull()
    expect(document.body.textContent).not.toMatch(/Friction opposes the motion|To think about/) // what is expected is not shown before there is an answer
    expect(document.querySelectorAll("[data-service-label]").length).toBe(1)
    expect(document.querySelector("[data-service-label]")!.textContent).toMatch(/^Experimental and rule-based: patterns of English words/)
    expect(document.body.textContent).not.toMatch(/\d+\s?%|score:|passed|failed/i)
  })

  it("sends the answer exactly as written, and shows the feedback as the service gave it, quoting the student", async () => {
    const m = open()
    await start()
    const words = "  Friction opposes the motion.\n\nIt depends on mu.  "
    fireEvent.change(box(0), { target: { value: words } })
    send()
    await waitFor(() => expect(document.querySelector("[data-feedback]")).toBeTruthy())
    const call = answerCalls(m)[0]
    expect(call.body).toEqual({ question: "physics.first", text: words, language: "en" })
    expect(call.headers["idempotency-key"]).toBeTruthy()
    const fb = document.querySelector("[data-feedback]") as HTMLElement
    expect(fb.querySelector("[data-student-words]")!.textContent).toBe(words)
    const opposes = fb.querySelector("[data-point=opposes]")!
    expect(opposes.getAttribute("data-present")).toBe("true")
    expect(opposes.textContent).toMatch(/Friction opposes the motion: found in your words/)
    expect(opposes.querySelector("[data-quote]")!.textContent).toBe("You wrote: “opposes”")
    const mu = fb.querySelector("[data-point=mu]")!
    expect(mu.getAttribute("data-present")).toBe("true")
    expect(fb.querySelector("[data-caveat]")!.textContent).toMatch(/not a grade: there is no score and no pass or fail/)
    expect((box(0) as HTMLTextAreaElement).value).toBe("") // an answer that was sent leaves the box
  })

  it("says a point is not found with the hint, in words and shape, never in the colours of a grade", async () => {
    open()
    await start()
    fireEvent.change(box(1), { target: { value: "I do not know." } })
    send(1)
    await waitFor(() => expect(document.querySelector("[data-point=net]")).toBeTruthy())
    const net = document.querySelector("[data-point=net]")!
    expect(net.getAttribute("data-present")).toBe("false")
    expect(net.textContent).toMatch(/not found in your words/)
    expect(net.textContent).toMatch(/To think about: Say which forces are added\./)
    const html = document.querySelector("[data-feedback]")!.outerHTML
    expect(html).not.toMatch(/(green|red)|#438a65|#b84e4e|#5c9b77|#54a27b|text-destructive|bg-\[#e[a-f]/i)
    expect(net.querySelector("svg")).toBeTruthy() // a shape, not a colour alone
  })

  it("keeps an answer in another language, and says it was not read, with no point checked", async () => {
    const m = open()
    await start()
    fireEvent.change(screen.getAllByLabelText("Language of your answer")[0], { target: { value: "ta" } })
    expect(document.body.textContent).toMatch(/The rules read English only\. An answer in another language is kept, but not read/)
    fireEvent.change(box(0), { target: { value: "உராய்வு எதிர்க்கும்" } })
    send()
    await waitFor(() => expect(document.querySelector("[data-not-read]")).toBeTruthy())
    expect(answerCalls(m)[0].body.language).toBe("ta")
    expect(document.querySelector("[data-not-read]")!.textContent).toMatch(/not read.*no point was checked/)
    expect(document.querySelector("[data-point]")).toBeNull()
    expect(document.querySelector("[data-student-words]")!.textContent).toBe("உராய்வு எதிர்க்கும்")
  })

  it("counts characters, refuses more than 5000, and sends nothing until Send is pressed", async () => {
    const m = open()
    await start()
    fireEvent.change(box(0), { target: { value: "x".repeat(5001) } })
    expect(document.body.textContent).toMatch(/5001 of 5000 characters/)
    expect((screen.getAllByRole("button", { name: "Send this answer" })[0] as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole("alert").textContent).toMatch(/at most 5000 characters/)
    expect(answerCalls(m).length).toBe(0)
  })

  it("puts what the microphone hears in the box for review, and never sends it by itself", async () => {
    type Handler = ((e: unknown) => void) | null
    const live: { onresult: Handler; onend: (() => void) | null }[] = []
    class FakeRecognition {
      lang = ""; interimResults = false; continuous = false; maxAlternatives = 1
      onresult: Handler = null; onerror: Handler = null; onend: (() => void) | null = null
      start() { live.push(this) }
      stop() { this.onend?.() }
      abort() {}
    }
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition)
    Object.defineProperty(window, "webkitSpeechRecognition", { value: FakeRecognition, configurable: true })
    try {
      const m = open()
      await start()
      fireEvent.click((await screen.findAllByRole("button", { name: /Use the microphone to dictate your answer/ }))[0])
      expect(await screen.findByText(/Your browser will listen through the microphone/)).toBeTruthy()
      expect(document.body.textContent).toMatch(/Nothing is sent until you press Send this answer/)
      fireEvent.click(screen.getByRole("button", { name: "Start listening" }))
      live[0].onresult!({ results: [[{ transcript: "friction acts against the motion" }]] })
      await waitFor(() => expect(box(0).value).toBe("friction acts against the motion"))
      expect(answerCalls(m).length).toBe(0)
      send()
      await waitFor(() => expect(answerCalls(m).length).toBe(1))
    } finally {
      delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    }
  })

  it("on 429 says the wait, keeps the words, and sends again only when asked", async () => {
    const m = open()
    await start()
    m.practice.limitNext(/\/answers/, "compile", 2)
    fireEvent.change(box(0), { target: { value: "Friction opposes it." } })
    send()
    const alert = await screen.findByText(/Too many requests to read or practise in a short time\. Wait 2 seconds, then try again/)
    expect(alert.closest("[data-problem]")!.textContent).toMatch(/Your answer is still in the box/)
    expect(box(0).value).toBe("Friction opposes it.")
    const retry = screen.getByRole("button", { name: /Try again \(in 2 seconds\)/ }) as HTMLButtonElement
    expect(retry.disabled).toBe(true)
    await waitFor(() => expect((screen.getByRole("button", { name: "Try again" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 4000 })
    expect(answerCalls(m).length).toBe(1)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(document.querySelector("[data-feedback]")).toBeTruthy())
    expect(answerCalls(m).length).toBe(2)
  })

  it("keeps unsent words in this tab's memory under the person and the session, so an ended session loses nothing, and an explicit sign-out clears them", async () => {
    open()
    await start()
    const sid = document.querySelector("[data-session]")!.getAttribute("data-session")!
    fireEvent.change(box(0), { target: { value: "My unsent explanation." } })
    const { getDraft, draftKey, clearAllDrafts } = await import("@/lib/draft-store")
    const slot = draftKey("u1", `defence:${sid}:physics.first`)
    await waitFor(() => expect(getDraft(slot)).toEqual({ value: "My unsent explanation." }))
    cleanup() // the page goes away (a session that ended), the tab does not
    expect(getDraft(slot)).toEqual({ value: "My unsent explanation." })
    expect(getDraft(draftKey("someone-else", `defence:${sid}:physics.first`))).toEqual({})
    clearAllDrafts() // what an explicit sign-out does
    expect(getDraft(slot)).toEqual({})
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toMatch(/unsent explanation/)
  })

  it("shows the sessions of the document, resumes one with its answers, and deletes one after a question that says what goes with it", async () => {
    const m = open()
    await start()
    fireEvent.change(box(0), { target: { value: "Friction opposes it." } })
    send()
    await waitFor(() => expect(document.querySelector("[data-feedback]")).toBeTruthy())
    fireEvent.click(screen.getByRole("button", { name: /Back to the sessions of this document/ }))
    const row = await waitFor(() => { const r = document.querySelector("[data-session-row]"); expect(r).toBeTruthy(); return r as HTMLElement })
    expect(row.textContent).toMatch(/1 of 2 questions answered/)
    fireEvent.click(within(row).getByRole("button", { name: /Resume the session started/ }))
    await screen.findByRole("heading", { name: /Practice session on/ })
    expect(document.querySelector("[data-student-words]")!.textContent).toBe("Friction opposes it.")
    fireEvent.click(screen.getByRole("button", { name: /Back to the sessions of this document/ }))
    const again = await waitFor(() => { const r = document.querySelector("[data-session-row]"); expect(r).toBeTruthy(); return r as HTMLElement })
    fireEvent.click(within(again).getByRole("button", { name: /Delete the session started/ }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/every answer you gave in it, with the feedback.*anything you kept from it in your knowledge graph.*cannot be undone/)
    expect(m.seen.some((s) => s.method === "DELETE")).toBe(false)
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(document.querySelector("[data-session-row]")).toBeTruthy()
    fireEvent.click(within(document.querySelector("[data-session-row]") as HTMLElement).getByRole("button", { name: /Delete the session started/ }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete the session" }))
    await waitFor(() => expect(document.querySelector("[data-session-row]")).toBeNull())
    expect(m.seen.filter((s) => s.method === "DELETE").length).toBe(1)
    expect(document.body.textContent).toMatch(/There are no sessions on this document yet/)
  })
})

describe("oral defence: keeping an answer as evidence is an explicit choice", () => {
  const answered = async (setup?: Opts["setup"]) => {
    const m = open({ setup })
    await start()
    fireEvent.change(box(0), { target: { value: "Friction opposes it." } })
    send()
    await waitFor(() => expect(document.querySelector("[data-feedback]")).toBeTruthy())
    return m
  }
  it("keeps nothing by itself", async () => {
    const m = await answered()
    expect(m.seen.some((s) => /\/knowledge/.test(s.path))).toBe(false)
  })
  it("says the graph is off, offers no way to keep, and links to turn it on", async () => {
    const m = await answered()
    fireEvent.click(screen.getByRole("button", { name: /Keep as evidence in your knowledge graph/ }))
    const dialog = await screen.findByRole("alertdialog")
    await waitFor(() => expect(dialog.textContent).toMatch(/Your knowledge graph is off, so nothing can be kept/))
    expect(within(dialog).getByRole("link", { name: "Turn it on first" }).getAttribute("href")).toBe("/app/knowledge")
    expect((within(dialog).getByRole("button", { name: "Keep this answer" }) as HTMLButtonElement).disabled).toBe(true)
    expect(m.seen.some((s) => s.method === "POST" && /evidence/.test(s.path))).toBe(false)
  })
  it("keeps exactly one answer, under a name the person chose, when the graph is on", async () => {
    const m = await answered(({ practice }) => { practice.graphOf(USER).granted = true })
    fireEvent.click(screen.getByRole("button", { name: /Keep as evidence in your knowledge graph/ }))
    const dialog = await screen.findByRole("alertdialog")
    const name = await within(dialog).findByLabelText("Name of the concept")
    expect((name as HTMLInputElement).value).toBe("Friction")
    fireEvent.change(name, { target: { value: "Friction on a slope" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep this answer" }))
    await waitFor(() => expect(m.seen.some((s) => s.method === "POST" && /evidence/.test(s.path))).toBe(true))
    const call = m.seen.find((s) => s.method === "POST" && /evidence/.test(s.path))!
    expect(Object.keys(call.body).sort()).toEqual(["answer_id", "document_id", "label", "session_id", "subject"])
    expect(call.body.label).toBe("Friction on a slope")
    expect(call.body.subject).toBe("physics")
    expect(call.headers["idempotency-key"]).toBeTruthy()
    const g = m.practice.graphOf(USER)
    expect(g.evidence.map((e) => e.kind)).toEqual(["explained"])
    await waitFor(() => expect(document.body.textContent).toMatch(/Kept in your knowledge graph, under “Friction on a slope”\. Nothing else was kept\./))
  })
})
