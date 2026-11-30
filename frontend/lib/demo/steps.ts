// The twelve steps of the demo: one place for their names, so the page, the timeline and the screen reader agree.
export interface StepInfo { id: string; title: string; short: string }
export const STEPS: StepInfo[] = [
  { id: "intro", title: "Introduction", short: "Intro" },
  { id: "input", title: "Natural-language input", short: "Input" },
  { id: "compiler", title: "Knowledge Compiler", short: "Compiler" },
  { id: "representations", title: "Representations", short: "Views" },
  { id: "consistency", title: "Cross-representation consistency", short: "Consistency" },
  { id: "lock", title: "Semantic Lock", short: "Lock" },
  { id: "ambiguity", title: "Ambiguity interruption", short: "Ambiguity" },
  { id: "edit", title: "Speak-to-Edit", short: "Edit" },
  { id: "multilingual", title: "Multilingual output", short: "Languages" },
  { id: "eyes-free", title: "Eyes-free workspace", short: "Eyes-free" },
  { id: "knowledge", title: "Knowledge graph", short: "Knowledge" },
  { id: "final", title: "Final workspace", short: "Final" },
]
