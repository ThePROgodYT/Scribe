// The one set of action creators. The visitor's controls and the presentation timeline both build their actions here.
import type { SpeechLevel } from "@/lib/scribe-core"
import type { DemoAction, MassModel, TabId, LockState } from "@/lib/demo/types"

export const A = {
  start: (): DemoAction => ({ t: "start" }),
  goStep: (step: number): DemoAction => ({ t: "goStep", step }),
  setText: (text: string): DemoAction => ({ t: "setText", text }),
  setField: (field: "subject" | "inLang" | "outLang", value: string): DemoAction => ({ t: "setField", field, value }),
  voiceSim: (): DemoAction => ({ t: "voiceSim" }),
  voiceConsent: (value: boolean): DemoAction => ({ t: "voiceConsent", value }),
  voiceHeard: (text: string): DemoAction => ({ t: "voiceHeard", text }),
  compile: (): DemoAction => ({ t: "compile" }),
  compileStage: (shown: number): DemoAction => ({ t: "compileStage", shown }),
  compileAll: (): DemoAction => ({ t: "compileAll" }),
  tab: (tab: TabId): DemoAction => ({ t: "tab", tab }),
  select: (id: string | null): DemoAction => ({ t: "select", id }),
  focusGraph: (): DemoAction => ({ t: "focusGraph" }),
  graphModel: (model: MassModel): DemoAction => ({ t: "graphModel", model }),
  graphMass: (mass: number): DemoAction => ({ t: "graphMass", mass }),
  lockToggle: (): DemoAction => ({ t: "lockToggle" }),
  lockView: (view: LockState["view"]): DemoAction => ({ t: "lockView", view }),
  lockInspect: (id: string | null): DemoAction => ({ t: "lockInspect", id }),
  lockAccept: (id: string): DemoAction => ({ t: "lockAccept", id }),
  lockRestore: (): DemoAction => ({ t: "lockRestore" }),
  lockDraft: (text: string, sentence?: number): DemoAction => ({ t: "lockDraft", text, sentence }),
  lockSubmit: (): DemoAction => ({ t: "lockSubmit" }),
  lockApprove: (id: string): DemoAction => ({ t: "lockApprove", id }),
  lockReject: (id: string): DemoAction => ({ t: "lockReject", id }),
  ambiText: (text: string): DemoAction => ({ t: "ambiText", text }),
  ambiAsk: (): DemoAction => ({ t: "ambiAsk" }),
  ambiPick: (index: 0 | 1 | null): DemoAction => ({ t: "ambiPick", index }),
  cmdDraft: (text: string): DemoAction => ({ t: "cmdDraft", text }),
  cmdRun: (text?: string, source?: "editor" | "eyes"): DemoAction => ({ t: "cmdRun", text, source }),
  undo: (): DemoAction => ({ t: "undo" }),
  redo: (): DemoAction => ({ t: "redo" }),
  lang: (lang: "en" | "ta"): DemoAction => ({ t: "lang", lang }),
  eyesMove: (to: number | "next" | "prev" | "first" | "last"): DemoAction => ({ t: "eyesMove", to }),
  eyesLevel: (level: SpeechLevel): DemoAction => ({ t: "eyesLevel", level }),
  eyesRate: (rate: number): DemoAction => ({ t: "eyesRate", rate }),
  eyesCurtain: (on: boolean): DemoAction => ({ t: "eyesCurtain", on }),
  eyesSpeakAloud: (on: boolean): DemoAction => ({ t: "eyesSpeakAloud", on }),
  eyesRead: (what: "current" | "where" | "review" | "graph" | "equation" | "explanation"): DemoAction => ({ t: "eyesRead", what }),
  kgSelect: (id: string | null): DemoAction => ({ t: "kgSelect", id }),
  kgView: (view: "graph" | "list"): DemoAction => ({ t: "kgView", view }),
  exportPrepare: (kind: "markdown" | "html" | "latex"): DemoAction => ({ t: "exportPrepare", kind }),
  spot: (id: string | null): DemoAction => ({ t: "spot", id }),
  intro: (n: number): DemoAction => ({ t: "intro", n }),
  endCard: (on: boolean): DemoAction => ({ t: "endCard", on }),
  reset: (): DemoAction => ({ t: "reset" }),
}

export type Acts = { [K in keyof typeof A]: (...args: Parameters<(typeof A)[K]>) => void }
export function bindActions(dispatch: (a: DemoAction) => void): Acts {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(A) as (keyof typeof A)[]) {
    const make = A[k] as (...a: never[]) => DemoAction
    out[k] = (...args: never[]) => dispatch(make(...args))
  }
  return out as Acts
}

/** Ids a scripted action may point at; components put the same id in data-spot-id. */
export const SPOT_IDS = ["text", "voice-sim", "compile", "tab-graph", "mass-slider", "mass-message", "mass-constant", "lock-accept", "lock-draft", "ambi-ask", "ambi-pick", "command", "undo", "lang-ta", "eyes-nav", "curtain", "kg-node", "export-markdown", "export-html", "export-latex"] as const
