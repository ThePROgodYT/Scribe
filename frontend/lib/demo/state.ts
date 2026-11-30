// The demo reducer. Pure: no clock, no network, no storage, no randomness. Every visitor control and every scripted
// timeline entry goes through this one function, so they cannot drift apart.
import {
  compareWording, compileDemo, fingerprints, initialDoc, validationChecks, STAGE_NAMES, T_WORDS, transformations,
  type DemoCompiled,
} from "@/lib/demo/model"
import { SAMPLE_TEXT } from "@/lib/demo/extractor"
import { HELP_TEXT, evaluateEquationCommand, parseCommand } from "@/lib/demo/commands"
import { NAV, describeObject, reviewText, speakEquation, LEVEL_WORDS, type NavId } from "@/lib/demo/speech"
import { buildExport } from "@/lib/demo/exports"
import { STEPS } from "@/lib/demo/steps"
import { OBJECT_IDS, STATE_VERSION, STEP_COUNT, type DemoAction, type DemoState, type Doc } from "@/lib/demo/types"

export function initialState(): DemoState {
  return {
    v: STATE_VERSION,
    started: false,
    step: 0,
    text: SAMPLE_TEXT,
    subject: "Physics",
    inLang: "English",
    outLang: "English",
    voice: { kind: "none", note: "", consent: false },
    compiled: null,
    compileShown: 0,
    tab: "explanation",
    selected: null,
    focusReq: 0,
    doc: null,
    past: [],
    future: [],
    lastEdit: null,
    lock: { on: true, view: "compare", inspect: null, accepted: [], draft: "", draftSentence: 1, held: [], note: "" },
    ambi: { text: "open bracket x plus two close bracket squared divided by x minus one", asked: false, choice: null },
    command: "",
    cmdLog: [],
    lang: "en",
    eyes: { cursor: 0, level: "brief", rate: 1, curtain: false, speakAloud: false, log: [] },
    kg: { selected: null, view: "graph" },
    lastExport: null,
    spot: null,
    intro: 3,
    endCard: false,
  }
}

const ctx = (s: DemoState): { c: DemoCompiled; doc: Doc } | null => (s.compiled !== null && s.doc ? { c: compileDemo(s.compiled), doc: s.doc } : null)
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const LOG_MAX = 16

/** Apply an edit to the document: versions and history move only for the objects whose content really changed. */
function commit(s: DemoState, next: Doc, label: string): DemoState {
  const x = ctx(s)
  if (!x) return s
  const before = fingerprints(x.c, x.doc)
  const raw = fingerprints(x.c, next)
  const changed = OBJECT_IDS.filter((id) => raw[id].h !== before[id].h)
  if (!changed.length) return s
  const versions = { ...next.versions }
  for (const id of changed) versions[id] = x.doc.versions[id] + 1
  const doc: Doc = { ...next, versions }
  const after = fingerprints(x.c, doc)
  return {
    ...s,
    doc,
    past: [...s.past, { doc: x.doc, label }].slice(-50),
    future: [],
    lastEdit: { label, changed, unchanged: OBJECT_IDS.filter((id) => !changed.includes(id)), before, after },
  }
}

function travel(s: DemoState, dir: "undo" | "redo"): DemoState {
  const x = ctx(s)
  const from = dir === "undo" ? s.past : s.future
  if (!x || !from.length) return s
  const snap = from[from.length - 1]
  const rest = from.slice(0, -1)
  const here = { doc: x.doc, label: snap.label }
  const before = fingerprints(x.c, x.doc)
  const after = fingerprints(x.c, snap.doc)
  const changed = OBJECT_IDS.filter((id) => before[id].h !== after[id].h || before[id].v !== after[id].v)
  return {
    ...s,
    doc: snap.doc,
    past: dir === "undo" ? rest : [...s.past, here],
    future: dir === "undo" ? [...s.future, here] : rest,
    lastEdit: { label: `${dir === "undo" ? "Undo" : "Redo"}: ${snap.label}`, changed, unchanged: OBJECT_IDS.filter((id) => !changed.includes(id)), before, after },
  }
}

const announce = (s: DemoState, text: string): DemoState => ({ ...s, eyes: { ...s.eyes, log: [...s.eyes.log, text].slice(-LOG_MAX) } })

export function whereText(s: DemoState): string {
  const nav = NAV[s.eyes.cursor]
  return `You are on step ${s.step + 1} of ${STEP_COUNT}, ${STEPS[s.step].title}. Object ${s.eyes.cursor + 1} of ${NAV.length}: ${nav.label}. Screen curtain ${s.eyes.curtain ? "on" : "off"}. Speech level ${LEVEL_WORDS[s.eyes.level].toLowerCase()}, rate ${s.eyes.rate}.`
}

function shortOf(id: NavId, c: DemoCompiled, doc: Doc, s: DemoState): string {
  switch (id) {
    case "equation": return doc.eq ? speakEquation(doc.eq, "brief") : "There is no equation."
    case "graph": return `Line graph of acceleration against force, ${doc.graph.massModel === "constant" ? "constant mass" : "changing mass"}.`
    case "diagram": return "A force arrow acting on an object."
    case "concepts": return `${c.concepts.length} concepts.`
    case "validation": { const ch = validationChecks(c, doc); return `${ch.filter((k) => k.status === "passed").length} checks passed, ${ch.filter((k) => k.status === "problem").length} with a problem.` }
    case "explanation": return `${describeObject("explanation", c, doc, s.eyes.level).split(/(?<=[.!?])\s+/).length} statements.`
  }
}

function moveEyes(s: DemoState, to: number): DemoState {
  const i = clamp(to, 0, NAV.length - 1)
  const x = ctx(s)
  const nav = NAV[i]
  const moved: DemoState = { ...s, eyes: { ...s.eyes, cursor: i }, tab: nav.id, selected: `obj:${nav.id}` }
  return announce(moved, x ? `${nav.label}, ${i + 1} of ${NAV.length}. ${shortOf(nav.id, x.c, x.doc, s)}` : `${nav.label}, ${i + 1} of ${NAV.length}. Nothing is compiled yet.`)
}

function readEyes(s: DemoState, what: "current" | "where" | "review" | "graph" | "equation" | "explanation"): DemoState {
  const x = ctx(s)
  if (what === "where") return announce(s, whereText(s))
  if (!x) return announce(s, "Nothing is compiled yet. Compile the text in step 2 first.")
  const id: NavId = what === "current" ? NAV[s.eyes.cursor].id : what === "review" ? "validation" : what
  if (what === "review") return announce(s, reviewText(x.c, x.doc))
  return announce(s, `${NAV.find((n) => n.id === id)!.label}. ${describeObject(id, x.c, x.doc, s.eyes.level)}`)
}

function runCommand(s: DemoState, raw: string, source: "editor" | "eyes"): DemoState {
  const text = raw.trim()
  const n = (s.cmdLog.at(-1)?.n ?? 0) + 1
  const log = (st: DemoState, outcome: "applied" | "refused" | "info", message: string): DemoState => {
    const withLog = { ...st, command: "", cmdLog: [...st.cmdLog, { n, source, text, outcome, message }].slice(-30) }
    return announce(withLog, `${outcome === "refused" ? "Refused. " : ""}${message}`)
  }
  if (!text) return s
  const x = ctx(s)
  const cmd = parseCommand(text)
  if (cmd.k === "unknown") return log(s, "refused", `I did not understand "${text}", so nothing changed and nothing was guessed. ${HELP_TEXT}`)
  if (cmd.k === "level") return log({ ...s, eyes: { ...s.eyes, level: cmd.level } }, "info", `Speech level set to ${LEVEL_WORDS[cmd.level].toLowerCase()}.`)
  if (cmd.k === "where") return log(s, "info", whereText(s))
  if (!x) return log(s, "refused", "Nothing is compiled yet, so there is nothing to work with. Compile the text first.")
  switch (cmd.k) {
    case "review": return log(s, "info", reviewText(x.c, x.doc))
    case "read": {
      const id: NavId = cmd.what === "current" ? NAV[s.eyes.cursor].id : cmd.what
      return log(s, "info", `${NAV.find((q) => q.id === id)!.label}. ${describeObject(id, x.c, x.doc, s.eyes.level)}`)
    }
    case "select": {
      const i = NAV.findIndex((q) => q.id === cmd.object)
      return log({ ...s, eyes: { ...s.eyes, cursor: i }, tab: cmd.object, selected: `obj:${cmd.object}` }, "info", `Selected ${NAV[i].label}. ${shortOf(cmd.object, x.c, x.doc, s)}`)
    }
    case "undo":
    case "redo": {
      if (!(cmd.count >= 1)) return log(s, "refused", `I did not understand how many to ${cmd.k}. Nothing changed.`)
      let cur = s
      let done = 0
      for (let i = 0; i < cmd.count; i++) { const nx = travel(cur, cmd.k); if (nx === cur) break; cur = nx; done++ }
      return done ? log(cur, "applied", `${cmd.k === "undo" ? "Undid" : "Redid"} ${done} change${done > 1 ? "s" : ""}.${cur.lastEdit ? ` ${cur.lastEdit.label}.` : ""}`) : log(s, "info", `Nothing to ${cmd.k}.`)
    }
    case "form":
    case "part": {
      const res = evaluateEquationCommand(x.c, x.doc.eq, cmd)
      if (!res.ok) return log(s, "refused", res.message)
      const next = commit(s, { ...x.doc, eq: res.next }, `Equation: "${text}"`)
      if (next === s) return log(s, "info", "The equation already reads that way. Nothing changed.")
      const changed = next.lastEdit?.changed ?? []
      const others = OBJECT_IDS.filter((id) => !changed.includes(id))
      return log(next, "applied", `${res.message} Changed: ${changed.join(", ")}. Unchanged: ${others.join(", ")}.`)
    }
  }
}

function applyRewrite(s: DemoState, sentence: number, text: string, cls: "T2" | "T3" | "T4", label: string): DemoState {
  const x = ctx(s)
  if (!x) return s
  return commit(s, { ...x.doc, explanationMode: "structured", rewrites: { ...x.doc.rewrites, [sentence]: { text, cls } } }, label)
}

export function reducer(s: DemoState, a: DemoAction): DemoState {
  switch (a.t) {
    case "start": return { ...s, started: true }
    case "goStep": return { ...s, step: clamp(Math.round(a.step), 0, STEP_COUNT - 1) }
    case "setText": return { ...s, text: a.text }
    case "setField": return { ...s, [a.field]: a.value }
    case "voiceSim":
      return { ...s, text: SAMPLE_TEXT, voice: { ...s.voice, kind: "simulation", note: "Voice input simulation. No microphone was used: the fixed sample text was typed for you." } }
    case "voiceConsent": return { ...s, voice: { ...s.voice, consent: a.value } }
    case "voiceHeard": return { ...s, text: a.text, voice: { ...s.voice, kind: "microphone", note: "Heard by your browser's speech recognition. Check the text before you compile." } }
    case "compile": {
      if (!s.text.trim()) return s
      const c = compileDemo(s.text)
      return {
        ...s, compiled: s.text, compileShown: 0, tab: "explanation", selected: null, doc: initialDoc(c), past: [], future: [], lastEdit: null,
        lock: { ...s.lock, inspect: null, accepted: [], held: [], note: "", draft: "", draftSentence: Math.min(1, Math.max(0, c.sentences.length - 1)) },
        cmdLog: [], lang: "en", eyes: { ...s.eyes, cursor: 0, log: [] },
      }
    }
    case "compileStage": return s.compiled === null ? s : { ...s, compileShown: clamp(Math.round(a.shown), 0, STAGE_NAMES.length) }
    case "compileAll": {
      const base = s.compiled === null ? reducer(s, { t: "compile" }) : s
      return base.compiled === null ? base : { ...base, compileShown: STAGE_NAMES.length }
    }
    case "tab": return { ...s, tab: a.tab }
    case "select": return { ...s, selected: a.id }
    case "focusGraph": return { ...s, tab: "graph", selected: "obj:graph", focusReq: s.focusReq + 1 }
    case "graphModel": {
      const x = ctx(s)
      return x ? commit(s, { ...x.doc, graph: { ...x.doc.graph, massModel: a.model } }, a.model === "constant" ? "Graph: constant mass" : "Graph: changing mass") : s
    }
    case "graphMass": {
      const x = ctx(s)
      const mass = clamp(Math.round(a.mass * 10) / 10, 0.5, 5)
      return x ? commit(s, { ...x.doc, graph: { ...x.doc.graph, mass } }, `Graph: mass ${mass} kg`) : s
    }
    case "lockToggle": return { ...s, lock: { ...s.lock, on: !s.lock.on, note: !s.lock.on ? "Semantic Lock is on: changes that alter a claim are held for your approval." : "Semantic Lock is off: changes that alter a claim are applied at once and flagged." } }
    case "lockView": return { ...s, lock: { ...s.lock, view: a.view } }
    case "lockInspect": return { ...s, lock: { ...s.lock, inspect: a.id } }
    case "lockAccept": {
      const x = ctx(s)
      if (!x) return s
      const ok = transformations(x.c, x.doc).filter((t) => t.cls === "T0" || t.cls === "T1" || t.cls === "T2").map((t) => t.id)
      const accepted = a.id === "all" ? ok : ok.includes(a.id) && !s.lock.accepted.includes(a.id) ? [...s.lock.accepted, a.id] : s.lock.accepted
      const base: DemoState = { ...s, lock: { ...s.lock, accepted, note: a.id === "all" ? "Accepted every formatting change (T0 to T2). Nothing that alters a claim was accepted." : "Accepted that formatting change." } }
      return a.id === "all" && x.doc.explanationMode !== "structured" ? commit(base, { ...x.doc, explanationMode: "structured" }, "Accept the structured form") : base
    }
    case "lockRestore": {
      const x = ctx(s)
      if (!x) return s
      const next = commit(s, { ...x.doc, explanationMode: "original", rewrites: {} }, "Restore your original wording")
      return { ...next, lock: { ...next.lock, accepted: [], note: "Your original wording is restored. Nothing was lost: it was stored unchanged all along." } }
    }
    case "lockDraft": return { ...s, lock: { ...s.lock, draft: a.text, draftSentence: a.sentence ?? s.lock.draftSentence } }
    case "lockSubmit": {
      const x = ctx(s)
      const text = s.lock.draft.trim()
      if (!x) return s
      if (!text) return { ...s, lock: { ...s.lock, note: "Type the new wording first." } }
      const sentence = clamp(s.lock.draftSentence, 0, x.c.sentences.length - 1)
      const r = compareWording(x.c, sentence, text)
      if (r.cls === "T2") {
        const next = applyRewrite(s, sentence, text, "T2", `Reword sentence ${sentence + 1}`)
        return { ...next, lock: { ...next.lock, note: `Applied as ${r.cls}, ${T_WORDS.T2.toLowerCase()}. ${r.reasons.join(" ")}` } }
      }
      if (s.lock.on) {
        if (s.lock.held.some((h) => h.sentence === sentence && h.text === text)) return s
        const id = `h${s.lock.held.length + 1}-${sentence}`
        return { ...s, lock: { ...s.lock, held: [...s.lock.held, { id, sentence, text, cls: r.cls, reasons: r.reasons }], note: `Held, not applied. This is ${r.cls}: ${T_WORDS[r.cls].toLowerCase()}. ${r.reasons.join(" ")}` } }
      }
      const next = applyRewrite(s, sentence, text, r.cls, `Reword sentence ${sentence + 1} (${r.cls}, lock off)`)
      return { ...next, lock: { ...next.lock, note: `Semantic Lock is off, so it was applied at once as ${r.cls}. ${r.reasons.join(" ")}` } }
    }
    case "lockApprove": {
      const h = s.lock.held.find((q) => q.id === a.id)
      if (!h) return s
      const next = applyRewrite(s, h.sentence, h.text, h.cls, `Reword sentence ${h.sentence + 1} (${h.cls}, approved)`)
      return { ...next, lock: { ...next.lock, held: next.lock.held.filter((q) => q.id !== a.id), note: `Approved by you and applied as ${h.cls}.` } }
    }
    case "lockReject": return s.lock.held.some((q) => q.id === a.id) ? { ...s, lock: { ...s.lock, held: s.lock.held.filter((q) => q.id !== a.id), note: "Rejected. Your wording is unchanged." } } : s
    case "ambiText": return { ...s, ambi: { text: a.text, asked: false, choice: null } }
    case "ambiAsk": return { ...s, ambi: { ...s.ambi, asked: true, choice: null } }
    case "ambiPick": return { ...s, ambi: { ...s.ambi, choice: a.index } }
    case "cmdDraft": return { ...s, command: a.text }
    case "cmdRun": return runCommand(s, a.text ?? s.command, a.source ?? "editor")
    case "undo": return travel(s, "undo")
    case "redo": return travel(s, "redo")
    case "lang": return { ...s, lang: a.lang }
    case "eyesMove": {
      const cur = s.eyes.cursor
      const to = a.to === "next" ? cur + 1 : a.to === "prev" ? cur - 1 : a.to === "first" ? 0 : a.to === "last" ? NAV.length - 1 : a.to
      return moveEyes(s, to)
    }
    case "eyesLevel": return announce({ ...s, eyes: { ...s.eyes, level: a.level } }, `Speech level: ${LEVEL_WORDS[a.level].toLowerCase()}.`)
    case "eyesRate": return { ...s, eyes: { ...s.eyes, rate: clamp(Math.round(a.rate * 100) / 100, 0.5, 2) } }
    case "eyesCurtain": return announce({ ...s, eyes: { ...s.eyes, curtain: a.on } }, a.on ? "Screen curtain on. The visuals are hidden. Everything is still available by keyboard and in text." : "Screen curtain off. The visuals are shown again.")
    case "eyesSpeakAloud": return { ...s, eyes: { ...s.eyes, speakAloud: a.on } }
    case "eyesRead": return readEyes(s, a.what)
    case "kgSelect": return { ...s, kg: { ...s.kg, selected: a.id } }
    case "kgView": return { ...s, kg: { ...s.kg, view: a.view } }
    case "exportPrepare": {
      const b = buildExport(a.kind, s)
      return { ...s, lastExport: { kind: a.kind, bytes: new TextEncoder().encode(b.text).length, preview: b.text.slice(0, 360) } }
    }
    case "spot": return { ...s, spot: a.id }
    case "intro": return { ...s, intro: clamp(Math.round(a.n), 0, 3) }
    case "endCard": return { ...s, endCard: a.on }
    case "reset": return initialState()
    case "hydrate": return a.state
  }
}

/** Shape check for a state read back from sessionStorage. Anything else is dropped, never trusted. */
export function restoreState(raw: unknown): DemoState | null {
  if (!raw || typeof raw !== "object") return null
  const o = raw as Partial<DemoState>
  if (o.v !== STATE_VERSION || typeof o.text !== "string" || typeof o.step !== "number" || typeof o.started !== "boolean") return null
  if (o.compiled !== null && typeof o.compiled !== "string") return null
  if (o.compiled !== null && !o.doc) return null
  const base = initialState()
  return { ...base, ...o, step: clamp(o.step, 0, STEP_COUNT - 1), lock: { ...base.lock, ...o.lock }, eyes: { ...base.eyes, ...o.eyes }, ambi: { ...base.ambi, ...o.ambi }, kg: { ...base.kg, ...o.kg }, voice: { ...base.voice, ...o.voice } } as DemoState
}
