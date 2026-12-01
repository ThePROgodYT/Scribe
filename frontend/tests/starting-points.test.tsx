import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { CreateDocument } from "@/components/scribe/create-document"
import { TemplateLibrary } from "@/components/scribe/template-library"
import { EXAMPLES, TEMPLATES } from "@/lib/subjects"
import { resetNav } from "./helpers"
import { mountApp } from "./support/render-app"

vi.mock("next/navigation", async () => {
  const { nav } = await import("./helpers")
  return { useRouter: () => ({ replace: nav.replace, push: nav.push }), usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams(nav.search) }
})
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

beforeEach(() => resetNav("/app/create"))
const posts = (m: { seen: { method: string }[] }) => m.seen.filter((s) => s.method !== "GET")
const words = () => screen.getByLabelText("Your words") as HTMLTextAreaElement

describe("templates are real starting points", () => {
  it("lists only what a reader does, says so, and keeps nothing in the browser's storage for the form", async () => {
    await render()
    const names = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)
    for (const t of TEMPLATES) expect(names).toContain(t.title)
    expect(document.body.textContent).toMatch(/Chemistry, biology, geography and engineering have no template/)
    expect(document.body.textContent).not.toMatch(/Lab report|Field observation|Reaction analysis|complexity|loop invariant|trajectory graph|evidence table|Multi-step proof/i)
    fireEvent.click(screen.getByRole("button", { name: /A block on an incline/ }))
    expect(window.sessionStorage.length).toBe(0)
  })
  async function render() { mountApp(<TemplateLibrary />); await screen.findByLabelText("Search templates") }

  it("opens the create form by a link with the template's id, and creates nothing", async () => {
    await render()
    fireEvent.click(screen.getByRole("button", { name: /A block on an incline/ }))
    const link = screen.getByRole("link", { name: /Start a document from this/ })
    expect(link.getAttribute("href")).toBe("/app/create?template=incline")
    expect(document.body.textContent).toMatch(/Nothing is created until you press Create document/)
  })

  it("filters by search and says when nothing matches", async () => {
    await render()
    fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "raga" } })
    expect(screen.getAllByRole("button", { name: /swara exercise/i }).length).toBeGreaterThan(0)
    fireEvent.change(screen.getByLabelText("Search templates"), { target: { value: "quantum" } })
    expect(screen.getByText("No matching templates")).toBeTruthy()
  })
})

describe("the create form, opened by a template", () => {
  it("fills the subject and a title, shows the questions as guidance, leaves the words empty, and never sends the questions", async () => {
    resetNav("/app/create", "?template=incline")
    const m = mountApp(<CreateDocument />)
    const t = TEMPLATES.find((x) => x.id === "incline")!
    const guide = await screen.findByRole("complementary")
    for (const p of t.prompts) expect(within(guide).getByText(p)).toBeTruthy()
    expect((screen.getByLabelText("Subject") as HTMLSelectElement).value).toBe("physics")
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(t.suggestedTitle)
    expect(words().value).toBe("")
    expect(words().getAttribute("aria-describedby")).toMatch(/guide/)
    expect(window.location.search).toBe("")
    expect(posts(m)).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText("Saved as your words.")
    const body = posts(m)[0] as unknown as { body: Record<string, unknown> }
    expect(body.body).not.toHaveProperty("words")
    for (const p of t.prompts) expect(JSON.stringify(body.body)).not.toContain(p)
    expect(JSON.stringify([...m.stub.docs.values()])).not.toContain(t.prompts[0])
    expect(document.querySelector("[data-template-guide]")).toBeNull()
  })

  it("keeps a title the person already typed", async () => {
    const first = mountApp(<CreateDocument />)
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "My own title" } })
    first.view.unmount()
    resetNav("/app/create", "?template=incline")
    mountApp(<CreateDocument />)
    await screen.findByRole("complementary")
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("My own title")
  })

  it("ignores an unknown template and changes nothing", async () => {
    resetNav("/app/create", "?template=evil")
    mountApp(<CreateDocument />)
    await screen.findByLabelText("Title")
    expect(screen.queryByRole("complementary")).toBeNull()
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("")
  })

  it("lets the guidance be hidden", async () => {
    resetNav("/app/create", "?template=sarali")
    mountApp(<CreateDocument />)
    fireEvent.click(await screen.findByRole("button", { name: "Hide the guidance" }))
    expect(screen.queryByRole("complementary")).toBeNull()
  })
})

describe("the create form, opened by an example", () => {
  it("puts the real example words in the form without creating anything, and saves exactly them when asked", async () => {
    resetNav("/app/create", "?subject=music&example=1")
    const m = mountApp(<CreateDocument />)
    await waitFor(() => expect(words().value).toBe(EXAMPLES.music!.words))
    expect((screen.getByLabelText("Subject") as HTMLSelectElement).value).toBe("music")
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(EXAMPLES.music!.title)
    expect(document.querySelector("[data-example-note]")!.textContent).toMatch(/Nothing has been saved/)
    expect(posts(m)).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Create document" }))
    await screen.findByText("Saved as your words.")
    expect((posts(m)[0] as unknown as { body: { words: string } }).body.words).toBe(EXAMPLES.music!.words)
  })

  it("never overwrites words already in the box without asking", async () => {
    const first = mountApp(<CreateDocument />)
    fireEvent.change(await screen.findByLabelText("Your words"), { target: { value: "my own unsaved words" } })
    first.view.unmount()
    resetNav("/app/create", "?subject=physics&example=1")
    mountApp(<CreateDocument />)
    const offer = await waitFor(() => { const o = document.querySelector("[data-example-offer]"); expect(o).toBeTruthy(); return o as HTMLElement })
    expect(words().value).toBe("my own unsaved words")
    fireEvent.click(within(offer).getByRole("button", { name: "Keep my words" }))
    expect(words().value).toBe("my own unsaved words")
    expect(document.querySelector("[data-example-offer]")).toBeNull()
  })

  it("replaces them only when told to", async () => {
    const first = mountApp(<CreateDocument />)
    fireEvent.change(await screen.findByLabelText("Your words"), { target: { value: "my own unsaved words" } })
    first.view.unmount()
    resetNav("/app/create", "?subject=physics&example=1")
    mountApp(<CreateDocument />)
    fireEvent.click(await screen.findByRole("button", { name: "Replace them with the example" }))
    expect(words().value).toBe(EXAMPLES.physics!.words)
  })

  it("for a subject with no example, sets only the subject", async () => {
    resetNav("/app/create", "?subject=chemistry&example=1")
    mountApp(<CreateDocument />)
    await waitFor(() => expect((screen.getByLabelText("Subject") as HTMLSelectElement).value).toBe("chemistry"))
    expect(words().value).toBe("")
    expect(document.querySelector("[data-example-note]")).toBeNull()
  })
})

describe("languages in the form say what will happen", () => {
  it("labels each language by whether the chosen subject reads it", async () => {
    mountApp(<CreateDocument />)
    const select = (await screen.findByLabelText("Language of your words")) as HTMLSelectElement
    const label = (v: string) => Array.from(select.options).find((o) => o.value === v)!.textContent
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["en", "ta", "hi", "te", "ml", "kn"])
    expect(label("en")).toBe("English (read)")
    expect(label("ta")).toBe("Tamil (read)")
    expect(label("hi")).toBe("Hindi (kept as written, not read)")
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "music" } })
    expect(label("ta")).toBe("Tamil (kept as written, not read)")
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "chemistry" } })
    expect(label("en")).toBe("English (kept as written, not read)")
  })
})

describe("the microphone in the create form", () => {
  class Fake {
    static last: Fake | null = null
    lang = ""; continuous = false; interimResults = false; maxAlternatives = 1; started = false
    onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null
    constructor() { Fake.last = this }
    start() { this.started = true }
    stop() { this.onend?.() }
    abort() {}
    say(text: string) { this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] }) }
  }
  afterEach(() => { Reflect.deleteProperty(window, "webkitSpeechRecognition"); Fake.last = null })

  it("says so where the browser has none, and offers no button", async () => {
    mountApp(<CreateDocument />)
    await waitFor(() => expect(document.querySelector("[data-no-microphone]")).toBeTruthy())
    expect(document.querySelector("[data-no-microphone]")!.textContent).toMatch(/no speech recognition, so you type your words/)
    expect(screen.queryByRole("button", { name: /microphone/i })).toBeNull()
    expect(document.body.textContent).not.toMatch(/simulation/i)
  })

  it("asks first with the notice, starts only after Start listening, puts what it hears in the box, and sends nothing", async () => {
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: Fake })
    const m = mountApp(<CreateDocument />)
    fireEvent.change(await screen.findByLabelText("Your words"), { target: { value: "First." } })
    fireEvent.click(await screen.findByRole("button", { name: "Use the microphone to dictate your words" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog.textContent).toMatch(/Your browser will listen through the microphone\. Depending on the browser, the audio may be sent to its speech service, outside SCRIBE and away from this device\. SCRIBE only receives the text, which is put in the box for you to check\. Nothing is saved until you press Create document\./)
    expect(Fake.last).toBeNull() // nothing listens before the answer
    fireEvent.click(within(dialog).getByRole("button", { name: "Start listening" }))
    expect(Fake.last!.started).toBe(true)
    expect(Fake.last!.lang).toBe("en-US")
    Fake.last!.say("then the second")
    await waitFor(() => expect(words().value).toBe("First. then the second"))
    expect(screen.getByRole("button", { name: "Stop listening for your words" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Stop listening for your words" }))
    expect(screen.getByRole("button", { name: "Use the microphone to dictate your words" })).toBeTruthy()
    expect(m.seen.filter((s) => s.method !== "GET")).toEqual([]) // no auto-send, no auto-save
  })

  it("does not listen when the person says no", async () => {
    Object.defineProperty(window, "webkitSpeechRecognition", { configurable: true, value: Fake })
    mountApp(<CreateDocument />)
    fireEvent.click(await screen.findByRole("button", { name: "Use the microphone to dictate your words" }))
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }))
    expect(Fake.last).toBeNull()
  })
})
