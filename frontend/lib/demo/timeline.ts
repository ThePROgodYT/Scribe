// The presentation as DATA: per step a start, a duration, a caption and the narration, and a list of scripted actions.
// Each scripted action is built by the same creators the visitor's controls use (lib/demo/actions.ts) and goes through
// the same reducer. Nothing here is a separate "fake path". The state at time t is the reducer folded over the actions
// whose time has come, so seeking to t and playing to t give the same state, forwards or backwards.
import { A } from "@/lib/demo/actions"
import { EXAMPLE_COMMAND } from "@/lib/demo/commands"
import { SAMPLE_TEXT } from "@/lib/demo/extractor"
import { initialState, reducer } from "@/lib/demo/state"
import { STEPS } from "@/lib/demo/steps"
import type { DemoAction, DemoState } from "@/lib/demo/types"

export interface TimelineStep { step: number; id: string; title: string; start: number; duration: number; caption: string; narration: string }
export interface TimelineEvent { at: number; action: DemoAction }

export const TOTAL_MS = 150_000
const S = 1000

const stepRows: [number, string, string][] = [
  [10, "Academic understanding should never be limited by how you write.", "Students understand ideas, but expressing them academically takes many different tools. SCRIBE starts from one explanation."],
  [14, "A student explains Newton's second law in plain words.", "SCRIBE is a voice-first academic knowledge compiler. Here, a student explains Newton's second law in plain words. The voice input shown is a labelled simulation."],
  [16, "Six stages, each a real function result, paced for viewing.", "The Knowledge Compiler finds the concepts, relationships and units, and parses the equation: force equals mass times acceleration. Background knowledge is marked as background, never passed off as the student's words."],
  [14, "One set of objects, six views. Select anything to see its source.", "The same explanation becomes a written answer, an equation, a graph and a diagram. Select any of them to see the sentence it came from."],
  [14, "A planted error, caught by a deterministic check.", "The consistency engine checks them against each other. We planted a graph with changing mass. SCRIBE flags the contradiction, and the student decides how to fix it."],
  [12, "Every change is classed. Meaning changes are held.", "Semantic Lock preserves the student's meaning. Formatting can be accepted. A rewording that changes the claim is held for approval."],
  [12, "Two readings, a different answer: so SCRIBE asks.", "When words have two meanings, SCRIBE asks instead of guessing. The two readings give different answers, so the student picks."],
  [14, "One command, one object changed. The rest stay identical.", "Speak-to-Edit changes one object at a time. This typed command rewrites only the equation, and the other objects stay exactly as they were."],
  [8, "A predefined Tamil sample, marked as needing review.", "Students can explain in Tamil. This sample is predefined, and awaits a teacher's review."],
  [14, "Keyboard, speech levels, structured descriptions, screen curtain.", "Blind students get the same content: keyboard navigation, the equation in words, a described graph, and editing with the screen hidden."],
  [8, "Encountered is not demonstrated.", "A knowledge graph links concepts, and separates what was met from what sample records demonstrate."],
  [14, "Everything in one place, with exports that work offline.", "The result is one connected answer, ready to export. SCRIBE. Think it. Explain it. SCRIBE it."],
]

let acc = 0
export const TIMELINE_STEPS: TimelineStep[] = stepRows.map(([seconds, caption, narration], i) => {
  const row: TimelineStep = { step: i, id: STEPS[i].id, title: STEPS[i].title, start: acc, duration: seconds * S, caption, narration }
  acc += seconds * S
  return row
})

const st = (i: number) => TIMELINE_STEPS[i].start
const ev = (at: number, action: DemoAction): TimelineEvent => ({ at, action })

/** A typing effect as data: the same setText action the text box uses, at a steady rate. */
function typing(from: number, to: number, text: string, make: (partial: string) => DemoAction, every = 100): TimelineEvent[] {
  const n = Math.max(1, Math.floor((to - from) / every))
  return Array.from({ length: n }, (_, i) => ev(from + i * every, make(text.slice(0, Math.round((text.length * (i + 1)) / n)))))
}

const events: TimelineEvent[] = [
  // 1 Introduction
  ev(0, A.start()), ev(0, A.goStep(0)), ev(0, A.intro(0)), ev(600, A.intro(1)), ev(3600, A.intro(2)), ev(6600, A.intro(3)),
  // 2 Natural-language input
  ev(st(1), A.goStep(1)), ev(st(1) + 300, A.spot("text")), ev(st(1) + 400, A.setText("")),
  ...typing(st(1) + 600, st(1) + 4600, SAMPLE_TEXT, A.setText),
  ev(st(1) + 5000, A.spot("voice-sim")), ev(st(1) + 5300, A.voiceSim()),
  ev(st(1) + 9500, A.spot("compile")), ev(st(1) + 11500, A.compile()), ev(st(1) + 12500, A.spot(null)),
  // 3 Knowledge Compiler: each stage is shown when its (real) result is revealed
  ev(st(2), A.goStep(2)),
  ev(st(2) + 800, A.compileStage(1)), ev(st(2) + 2600, A.compileStage(2)), ev(st(2) + 4400, A.compileStage(3)),
  ev(st(2) + 6200, A.compileStage(4)), ev(st(2) + 8000, A.compileStage(5)), ev(st(2) + 9800, A.compileStage(6)),
  ev(st(2) + 11200, A.select("c:law")), ev(st(2) + 13400, A.select("bg:rate")),
  // 4 Representations
  ev(st(3), A.goStep(3)), ev(st(3), A.select(null)), ev(st(3), A.tab("explanation")),
  ev(st(3) + 1800, A.tab("equation")), ev(st(3) + 2200, A.select("eq")),
  ev(st(3) + 4200, A.tab("graph")), ev(st(3) + 4300, A.spot("mass-slider")), ev(st(3) + 6000, A.graphMass(3)), ev(st(3) + 6100, A.spot(null)),
  ev(st(3) + 8000, A.tab("diagram")), ev(st(3) + 9800, A.tab("concepts")), ev(st(3) + 11400, A.tab("validation")),
  // 5 Consistency
  ev(st(4), A.goStep(4)), ev(st(4), A.tab("graph")), ev(st(4) + 1800, A.spot("mass-message")),
  ev(st(4) + 4000, A.focusGraph()), ev(st(4) + 4100, A.spot(null)),
  ev(st(4) + 7000, A.spot("mass-constant")), ev(st(4) + 8500, A.graphModel("constant")), ev(st(4) + 8600, A.spot(null)),
  // 6 Semantic Lock
  ev(st(5), A.goStep(5)), ev(st(5) + 400, A.lockView("original")), ev(st(5) + 1800, A.lockView("structured")), ev(st(5) + 3200, A.lockView("compare")),
  ev(st(5) + 4000, A.lockInspect("tr:l:c:law")), ev(st(5) + 5200, A.spot("lock-accept")), ev(st(5) + 5600, A.lockAccept("all")),
  ev(st(5) + 6600, A.spot("lock-draft")), ev(st(5) + 6800, A.lockDraft("Acceleration is proportional to force.", 1)), ev(st(5) + 8800, A.lockSubmit()), ev(st(5) + 9200, A.spot(null)),
  // 7 Ambiguity
  ev(st(6), A.goStep(6)), ev(st(6) + 1000, A.spot("ambi-ask")), ev(st(6) + 1500, A.ambiAsk()), ev(st(6) + 1600, A.spot(null)),
  ev(st(6) + 5200, A.spot("ambi-pick")), ev(st(6) + 5500, A.ambiPick(1)), ev(st(6) + 8200, A.ambiPick(0)), ev(st(6) + 8300, A.spot(null)),
  // 8 Speak-to-Edit
  ev(st(7), A.goStep(7)), ev(st(7) + 500, A.spot("command")),
  ...typing(st(7) + 800, st(7) + 4800, EXAMPLE_COMMAND, A.cmdDraft),
  ev(st(7) + 5600, A.cmdRun(EXAMPLE_COMMAND, "editor")), ev(st(7) + 5700, A.spot(null)),
  ev(st(7) + 9000, A.spot("undo")), ev(st(7) + 9300, A.undo()), ev(st(7) + 11300, A.redo()), ev(st(7) + 11400, A.spot(null)),
  // 9 Multilingual
  ev(st(8), A.goStep(8)), ev(st(8) + 1000, A.spot("lang-ta")), ev(st(8) + 1400, A.lang("ta")), ev(st(8) + 1500, A.spot(null)), ev(st(8) + 5400, A.lang("en")),
  // 10 Eyes-free: read the equation at two levels, describe the graph, then edit the equation by command with the curtain ON
  ev(st(9), A.goStep(9)), ev(st(9) + 300, A.spot("eyes-nav")), ev(st(9) + 800, A.eyesMove(1)), ev(st(9) + 1800, A.eyesRead("current")),
  ev(st(9) + 3200, A.eyesLevel("detailed")), ev(st(9) + 3600, A.eyesRead("current")),
  ev(st(9) + 4800, A.eyesLevel("brief")), ev(st(9) + 5000, A.eyesMove(2)), ev(st(9) + 5400, A.eyesRead("current")),
  ev(st(9) + 6800, A.spot("curtain")), ev(st(9) + 7100, A.eyesCurtain(true)), ev(st(9) + 8000, A.cmdRun("where am I", "eyes")),
  ev(st(9) + 9300, A.cmdRun("Change the equation to show force as mass times acceleration.", "eyes")),
  ev(st(9) + 12000, A.eyesCurtain(false)), ev(st(9) + 12100, A.spot(null)), ev(st(9) + 12300, A.eyesMove(1)),
  // 11 Knowledge graph
  ev(st(10), A.goStep(10)), ev(st(10) + 800, A.spot("kg-node")), ev(st(10) + 1200, A.kgSelect("acceleration")), ev(st(10) + 4100, A.spot(null)), ev(st(10) + 4200, A.kgSelect("rate-of-change")), ev(st(10) + 6800, A.spot(null)),
  // 12 Final workspace
  ev(st(11), A.goStep(11)), ev(st(11), A.select(null)),
  ev(st(11) + 2200, A.spot("export-markdown")), ev(st(11) + 2600, A.exportPrepare("markdown")),
  ev(st(11) + 5200, A.spot("export-html")), ev(st(11) + 5600, A.exportPrepare("html")),
  ev(st(11) + 8000, A.spot("export-latex")), ev(st(11) + 8400, A.exportPrepare("latex")), ev(st(11) + 8600, A.spot(null)),
  ev(st(11) + 10000, A.endCard(true)),
]

export const TIMELINE_EVENTS: TimelineEvent[] = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i).map((x) => x.e)

export const stepAt = (t: number): number => {
  let k = 0
  for (const s of TIMELINE_STEPS) if (t >= s.start) k = s.step
  return k
}

/** The whole UI state at time t, from scratch. Pure: the same t always gives the same state. */
export function stateAt(t: number): DemoState {
  const at = Math.max(0, Math.min(TOTAL_MS, t))
  let s = initialState()
  for (const e of TIMELINE_EVENTS) {
    if (e.at > at) break
    s = reducer(s, e.action)
  }
  return s
}

/** Playing forwards: apply only the actions between two moments. stateAt(b) equals advance(stateAt(a), a, b) for a <= b. */
export function advance(s: DemoState, from: number, to: number): DemoState {
  let cur = s
  for (const e of TIMELINE_EVENTS) {
    if (e.at <= from) continue
    if (e.at > to) break
    cur = reducer(cur, e.action)
  }
  return cur
}
