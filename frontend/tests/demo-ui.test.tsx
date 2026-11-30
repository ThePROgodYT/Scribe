import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {} }), usePathname: () => "/demo" }))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

import { DemoInteractive } from "@/components/demo/demo-interactive"
import { DemoPresentation, parseParams } from "@/components/demo/demo-presentation"
import { PresentationClock } from "@/lib/demo/clock"
import { STEPS } from "@/lib/demo/steps"
import { EXAMPLE_COMMAND } from "@/lib/demo/commands"
import { SAMPLE_TEXT } from "@/lib/demo/extractor"
import { TOTAL_MS, TIMELINE_STEPS } from "@/lib/demo/timeline"
import { initialState } from "@/lib/demo/state"
import { STORAGE_KEY } from "@/lib/demo/types"

const heading = () => document.getElementById("demo-step-heading")!
const start = () => fireEvent.click(screen.getByRole("button", { name: /Start the interactive demo/ }))
const next = () => fireEvent.click(screen.getByRole("button", { name: /^Next/ }))
const prev = () => fireEvent.click(screen.getByRole("button", { name: /^Previous/ }))
const settleStages = () => { for (let i = 0; i < 8; i++) act(() => { vi.advanceTimersByTime(560) }) }
const compileNow = () => { fireEvent.click(screen.getByRole("button", { name: /^Step 2: / })); act(() => { fireEvent.click(screen.getByRole("button", { name: /^Compile/ })) }); settleStages() }

function name(el: Element): string {
  const aria = el.getAttribute("aria-label")
  if (aria) return aria.trim()
  const by = el.getAttribute("aria-labelledby")
  if (by) return by.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? "").join(" ").trim()
  if (el.id) { const l = document.querySelector(`label[for="${el.id}"]`); if (l?.textContent) return l.textContent.trim() }
  const wrap = el.closest("label")
  if (wrap?.textContent) return wrap.textContent.trim()
  return (el.textContent ?? "").trim() || (el.getAttribute("title") ?? "")
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe("interactive demo: twelve steps in any order", () => {
  it("shows a chooser first, with Interactive, Presentation and a clear exit", () => {
    render(<DemoInteractive />)
    expect(screen.getByRole("heading", { name: /Interactive Demo/ })).toBeTruthy()
    expect(screen.getByRole("link", { name: /Open Presentation Mode/ }).getAttribute("href")).toBe("/demo/presentation")
    expect(screen.getByRole("link", { name: /Exit the demo/ }).getAttribute("href")).toBe("/")
  })
  it("walks all 12 steps with Next and back with Previous, moving focus to each step heading", () => {
    render(<DemoInteractive />)
    start()
    for (let i = 0; i < 12; i++) {
      expect(heading().textContent).toBe(STEPS[i].title)
      expect(screen.getByText(`Step ${i + 1} of 12`, { selector: "p.scribe-kicker" })).toBeTruthy()
      if (i < 11) { next(); expect(document.activeElement).toBe(heading()) }
    }
    expect((screen.getByRole("button", { name: /^Next/ }) as HTMLButtonElement).disabled).toBe(true)
    for (let i = 10; i >= 0; i--) { prev(); expect(heading().textContent).toBe(STEPS[i].title) }
    expect((screen.getByRole("button", { name: /^Previous/ }) as HTMLButtonElement).disabled).toBe(true)
  })
  it("jumps to any step from the progress buttons, before anything is compiled, and says what is missing", () => {
    render(<DemoInteractive />)
    start()
    for (const i of [11, 5, 9, 3, 7, 2, 10, 0]) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Step ${i + 1}: `) }))
      expect(heading().textContent).toBe(STEPS[i].title)
      if (i >= 2) expect(screen.getByText("Nothing is compiled yet.")).toBeTruthy()
    }
  })
  it("compiles from the gate of a later step, and the step then shows its work", () => {
    render(<DemoInteractive />)
    start()
    fireEvent.click(screen.getByRole("button", { name: /^Step 4: / }))
    fireEvent.click(screen.getByRole("button", { name: "Compile the sample text now" }))
    expect(screen.getByRole("tab", { name: "Equation" })).toBeTruthy()
    expect(screen.queryByText("Nothing is compiled yet.")).toBeNull()
  })
  it("every control at every step has an accessible name", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    for (let i = 0; i < 12; i++) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Step ${i + 1}: `) }))
      for (const el of document.querySelectorAll("button, input, select, textarea, a[href], [role=tab], [role=radio], [role=option]")) {
        expect(name(el), `step ${i + 1}: <${el.tagName.toLowerCase()} ${el.className.toString().slice(0, 40)}>`).not.toBe("")
      }
    }
  })
})

describe("real work in the browser", () => {
  it("step 2 to 5: compile, six stages shown as they finish, the planted inconsistency, then the fix re-runs the check", () => {
    render(<DemoInteractive />)
    start()
    next()
    fireEvent.click(screen.getByRole("button", { name: /Voice input simulation/ }))
    expect(screen.getAllByText(/Voice input simulation\. No microphone was used/).length).toBeGreaterThan(0)
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Compile" })) })
    next()
    expect(screen.getByText("1. Understanding the explanation")).toBeTruthy()
    expect(screen.queryAllByText("Done").length).toBe(0)
    act(() => { vi.advanceTimersByTime(600) })
    expect(screen.getAllByText("Done").length).toBe(1)
    settleStages()
    expect(screen.getAllByText("Done").length).toBe(6)
    expect(screen.getByText(/Paced for viewing|All six stages finished/)).toBeTruthy()
    expect(screen.getByText("Acceleration is the rate of change of velocity")).toBeTruthy()
    expect(screen.getAllByText("Background from the demo glossary").length).toBe(1)
    next(); next()
    expect(heading().textContent).toBe("Cross-representation consistency")
    const msg = screen.getByRole("button", { name: /Potential inconsistency: The graph uses a changing mass assumption, while the written explanation assumes constant mass\./ })
    fireEvent.click(msg)
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Graph region")
    fireEvent.click(screen.getByRole("button", { name: "Choose constant mass" }))
    expect(screen.getByText(/Checked: the graph uses one mass, 2 kg/)).toBeTruthy()
    expect(screen.queryByText(/Potential inconsistency: The graph/)).toBeNull()
  })
  it("step 7: the real parser asks, with both readings, and picking updates the object", () => {
    render(<DemoInteractive />)
    start()
    fireEvent.click(screen.getByRole("button", { name: /^Step 7: / }))
    fireEvent.click(screen.getByRole("button", { name: "Read these words" }))
    expect(screen.getByText("Divided by the whole of x minus one, or divided by x and then minus one?")).toBeTruthy()
    expect(screen.getByText(/different numbers when x = 3: 12\.5 and 7\.3333/)).toBeTruthy()
    expect(screen.getByText(/Waiting for your choice/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole("radio")[1])
    expect(screen.getByText(/Set to reading 2/)).toBeTruthy()
  })
  it("step 8: the command changes only the equation; unknown commands are refused; undo and redo work", () => {
    render(<DemoInteractive />)
    start()
    compileNow() // not on step 2 yet: use the gate instead
    fireEvent.click(screen.getByRole("button", { name: /^Step 8: / }))
    const box = screen.getByLabelText("Type a command") as HTMLInputElement
    fireEvent.change(box, { target: { value: "make it prettier" } })
    fireEvent.click(screen.getByRole("button", { name: "Run" }))
    expect(screen.getByText(/nothing was guessed/)).toBeTruthy()
    fireEvent.change(box, { target: { value: EXAMPLE_COMMAND } })
    fireEvent.click(screen.getByRole("button", { name: "Run" }))
    const proof = screen.getByRole("table")
    const row = (n: string) => within(proof).getByRole("row", { name: new RegExp(`^${n}`) })
    expect(within(row("Equation")).getByText("Changed")).toBeTruthy()
    for (const o of ["Explanation", "Graph", "Diagram", "Concepts"]) expect(within(row(o)).getByText("Unchanged")).toBeTruthy()
    expect(screen.getByText("Version 2")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }))
    expect(screen.getByText("Version 1")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Redo/ }))
    expect(screen.getByText("Version 2")).toBeTruthy()
  })
  it("if the text no longer states F = ma, the equation does not appear anywhere", () => {
    render(<DemoInteractive />)
    start()
    next()
    fireEvent.change(screen.getByLabelText("Your explanation"), { target: { value: "Force is measured in newtons, mass in kilograms and acceleration in metres per second squared." } })
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Compile" })) })
    settleStages()
    next()
    expect(screen.getByText(/No equation found/)).toBeTruthy()
    next()
    fireEvent.click(screen.getByRole("tab", { name: "Equation" }))
    expect(screen.getByText(/does not state F = ma, so there is no equation/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^Step 8: / }))
    expect(screen.getByText("Your text does not state F = ma, so there is no equation.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /^Step 5: / }))
    expect(screen.getByText("Your text does not state F = ma, so there is no equation.")).toBeTruthy()
  })
  it("the tabs work by arrow keys and the eyes-free list announces by arrow keys", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 4: / }))
    const tabs = screen.getByRole("tablist")
    fireEvent.keyDown(within(tabs).getByRole("tab", { name: "Explanation" }), { key: "ArrowRight" })
    expect(within(tabs).getByRole("tab", { name: "Equation" }).getAttribute("aria-selected")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: /^Step 10: / }))
    const list = screen.getByRole("listbox")
    fireEvent.keyDown(list, { key: "ArrowDown" })
    expect(screen.getByRole("log").textContent).toMatch(/Equation, 2 of 6\. Force equals mass multiplied by acceleration\./)
    fireEvent.keyDown(list, { key: "Enter" })
    expect(screen.getByRole("log").textContent).toMatch(/Equation\. Force equals mass multiplied by acceleration\./)
    fireEvent.keyDown(list, { key: "w" })
    expect(screen.getByRole("log").textContent).toMatch(/You are on step 10 of 12, Eyes-free workspace\. Object 2 of 6: Equation/)
    fireEvent.click(screen.getByRole("button", { name: /Screen curtain: off/ }))
    expect(screen.queryByRole("group", { name: "Equation" })).toBeNull()
    expect(screen.getByText(/Screen curtain on\. The visuals are not drawn/)).toBeTruthy()
  })
  it("says speech is shown as text when the browser has no speech synthesis, and never speaks on its own", () => {
    const speak = vi.fn()
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() })
    vi.stubGlobal("SpeechSynthesisUtterance", function (this: { text: string }, t: string) { this.text = t })
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 10: / }))
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" })
    expect(speak).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: /Read aloud/ }))
    expect(speak).toHaveBeenCalledTimes(1)
  })
  it("step 12: only Markdown, HTML and LaTeX downloads are enabled; Word and PDF say why not", () => {
    const urls: string[] = []
    ;(URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => { urls.push(String(b.size)); return "blob:x" }
    ;(URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {}
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 12: / }))
    for (const n of [/Markdown/, /HTML/, /LaTeX/]) expect((screen.getByRole("button", { name: n }) as HTMLButtonElement).disabled).toBe(false)
    for (const n of [/Word/, /PDF/]) expect((screen.getByRole("button", { name: n }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/Needs the export service, which is not used in this demo/)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Markdown/ }))
    expect(urls.length).toBe(1)
    expect(screen.getByText(/Prepared/).textContent).toMatch(/Markdown/)
    expect(screen.getByRole("link", { name: /Start creating/ }).getAttribute("href")).toBe("/sign-in")
  })
  it("the end card is a real state in the interactive demo too, and you can go back", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 12: / }))
    fireEvent.click(screen.getByRole("button", { name: "Show the end card" }))
    expect(screen.getByText("Think it. Explain it. SCRIBE it.")).toBeTruthy()
    expect(screen.getByRole("link", { name: /Start creating/ }).getAttribute("href")).toBe("/sign-in")
    expect(screen.queryByRole("button", { name: /Markdown/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Back to the workspace" }))
    expect(screen.getByRole("button", { name: /Markdown/ })).toBeTruthy()
  })
  it("Tamil text carries lang=ta and is labelled as a predefined sample that needs review", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 9: / }))
    expect(screen.getAllByText(/Predefined sample translation, not machine translated live; needs review by a Tamil physics teacher/).length).toBeGreaterThan(0)
    expect(document.querySelectorAll('[lang="ta"]').length).toBeGreaterThan(2)
    expect(document.body.textContent).not.toMatch(/reviewed by a/i)
    fireEvent.click(screen.getByRole("radio", { name: "தமிழ்" }))
    expect(document.querySelector('ul[lang="ta"]')).toBeTruthy()
  })
  it("the knowledge graph tells encountered from demonstrated, with a list alternative", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 11: / }))
    expect(screen.getByRole("button", { name: "Force: Encountered" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Rate of change: Demonstrated (seeded)" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Rate of change: Demonstrated (seeded)" }))
    expect(screen.getAllByText("Seeded demonstration records").length).toBeGreaterThan(1)
    fireEvent.click(screen.getByRole("button", { name: /^List/ }))
    expect(screen.getByRole("button", { name: /Differentiation/ })).toBeTruthy()
  })
})

describe("isolation", () => {
  it("never calls fetch, writes only the demo key in sessionStorage, and never touches localStorage", () => {
    const fetchSpy = vi.fn(() => { throw new Error("network used") })
    vi.stubGlobal("fetch", fetchSpy)
    const sessionSet = vi.spyOn(Storage.prototype, "setItem")
    render(<DemoInteractive />)
    start()
    compileNow()
    for (let i = 0; i < 12; i++) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Step ${i + 1}: `) }))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(sessionSet).toHaveBeenCalled()
    for (const call of sessionSet.mock.calls) expect(String(call[0]).startsWith(STORAGE_KEY)).toBe(true)
    expect(window.localStorage.length).toBe(0)
    expect(document.cookie).toBe("")
    sessionSet.mockRestore()
  })
  it("survives a refresh: a new mount restores the step, the compile and an edit from sessionStorage", () => {
    const first = render(<DemoInteractive />)
    start()
    compileNow()
    fireEvent.click(screen.getByRole("button", { name: /^Step 8: / }))
    fireEvent.change(screen.getByLabelText("Type a command"), { target: { value: EXAMPLE_COMMAND } })
    fireEvent.click(screen.getByRole("button", { name: "Run" }))
    first.unmount()
    expect(window.sessionStorage.getItem(`${STORAGE_KEY}:interactive`)).toContain("Change the equation")
    render(<DemoInteractive />)
    expect(heading().textContent).toBe("Speak-to-Edit")
    expect(screen.getByText("Version 2")).toBeTruthy()
  })
  it("a state from another version is ignored, not trusted", () => {
    window.sessionStorage.setItem(`${STORAGE_KEY}:interactive`, JSON.stringify({ ...initialState(), v: 0, started: true, step: 5 }))
    render(<DemoInteractive />)
    expect(screen.getByRole("heading", { name: /Interactive Demo/ })).toBeTruthy()
  })
  it("one reset returns to the first step and the initial state", () => {
    render(<DemoInteractive />)
    start()
    compileNow()
    next(); next()
    fireEvent.click(screen.getByRole("button", { name: /Restart demo/ }))
    expect(heading().textContent).toBe("Introduction")
    const saved = JSON.parse(window.sessionStorage.getItem(`${STORAGE_KEY}:interactive`)!)
    expect(saved.compiled).toBeNull()
    expect(saved.text).toBe(SAMPLE_TEXT)
  })
})

describe("presentation clock and keyboard", () => {
  it("next, previous, restart, speed and auto-advance", () => {
    const c = new PresentationClock()
    c.next(); expect(c.t).toBe(TIMELINE_STEPS[1].start)
    c.seek(TIMELINE_STEPS[1].start + 3000); c.previous(); expect(c.t).toBe(TIMELINE_STEPS[1].start)
    c.previous(); expect(c.t).toBe(0)
    c.jump(11); c.next(); expect(c.t).toBe(TOTAL_MS)
    c.restart(); expect(c.t).toBe(0)
    c.setSpeed(1.5); c.play(); c.tick(1000); expect(c.t).toBe(1500)
    c.setAutoAdvance(false); c.seek(9500); c.tick(2000)
    expect(c.playing).toBe(false)
    expect(c.t).toBe(TIMELINE_STEPS[0].duration - 1)
    c.setAutoAdvance(true); c.play(); c.tick(1e9); expect(c.t).toBe(TOTAL_MS); expect(c.playing).toBe(false)
  })
  it("reads its options from the address", () => {
    expect(parseParams("?capture=1")).toMatchObject({ capture: true, chrome: false, autoplay: false })
    expect(parseParams("?capture=1&chrome=1").chrome).toBe(true)
    expect(parseParams("?chrome=0&autoplay=1&speed=1.25&captions=0&t=5000")).toMatchObject({ chrome: false, autoplay: true, speed: 1.25, captions: false, t: 5000 })
    expect(parseParams("?speed=9").speed).toBe(1)
  })
})

describe("capture mode", () => {
  beforeEach(() => { vi.useRealTimers() })
  const mount = async (search: string) => {
    window.history.replaceState(null, "", `/demo/presentation${search}`)
    vi.useRealTimers()
    render(<DemoPresentation />)
  }
  it("exposes window.__scribeDemo only with capture=1", async () => {
    await mount("")
    await screen.findByText(/Step 1 of 12 · Introduction/)
    expect((window as unknown as { __scribeDemo?: unknown }).__scribeDemo).toBeUndefined()
    cleanup()
    await mount("?capture=1&chrome=0")
    await screen.findByText(/Step 1 of 12 · Introduction/)
    const api = (window as unknown as { __scribeDemo: { ready: Promise<void>; seek: (ms: number) => Promise<void>; duration: number; steps: { start: number }[] } }).__scribeDemo
    expect(api.duration).toBe(150000)
    expect(api.steps).toHaveLength(12)
    await api.ready
  })
  it("seek puts the whole UI in the state at that time, backwards too, and is idempotent", async () => {
    await mount("?capture=1&chrome=0")
    await screen.findByText(/Step 1 of 12 ·/)
    const api = (window as unknown as { __scribeDemo: { seek: (ms: number) => Promise<void> } }).__scribeDemo
    const text = () => document.querySelector(".demo-stage")!.textContent
    await api.seek(96000)
    expect(screen.getAllByText(/Step 8 of 12 · Speak-to-Edit/).length).toBeGreaterThan(0)
    const at96 = text()
    await api.seek(30000)
    expect(screen.getAllByText(/Step 3 of 12 · Knowledge Compiler/).length).toBeGreaterThan(0)
    await api.seek(96000)
    expect(text()).toBe(at96)
    await api.seek(96000)
    expect(text()).toBe(at96)
    await api.seek(0)
    expect(screen.getAllByText(/Step 1 of 12 · Introduction/).length).toBeGreaterThan(0)
    await api.seek(150000)
    expect(screen.getAllByText(/Step 12 of 12 · Final workspace/).length).toBeGreaterThan(0)
    expect(document.querySelector(".demo-capture")).toBeTruthy()
  })
  it("the stage is a fixed 16:9 box and the controller is hidden with chrome=0", async () => {
    await mount("?capture=1&chrome=0")
    await screen.findByText(/Step 1 of 12 ·/)
    const stage = screen.getByTestId("stage")
    expect(stage.style.width).toBe("1600px")
    expect(stage.style.height).toBe("900px")
    expect(screen.queryByRole("toolbar", { name: "Presentation controls" })).toBeNull()
    expect(stage.querySelector("[inert]")).toBeTruthy()
  })
  it("with the controller shown, it has labelled controls and the keyboard works", async () => {
    await mount("?chrome=1")
    await screen.findByRole("toolbar", { name: "Presentation controls" })
    for (const el of document.querySelectorAll('[role=toolbar] button, [role=toolbar] input, [role=toolbar] select, [role=toolbar] a')) expect(name(el), el.outerHTML.slice(0, 80)).not.toBe("")
    fireEvent.keyDown(window, { key: "ArrowRight" })
    await screen.findAllByText(/Step 2 of 12 ·/)
    fireEvent.keyDown(window, { key: "End" })
    await screen.findAllByText(/Step 12 of 12 ·/)
    fireEvent.keyDown(window, { key: "Home" })
    await screen.findAllByText(/Step 1 of 12 ·/)
    fireEvent.keyDown(window, { key: " " })
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy()
    fireEvent.keyDown(window, { key: " " })
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy()
  })
})
