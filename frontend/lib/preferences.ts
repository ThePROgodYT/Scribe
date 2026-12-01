import type { Preferences } from "@/lib/api/client"

export type PreferenceKey = Exclude<keyof Preferences, "version" | "updated_at">

export const PREFERENCE_KEYS: PreferenceKey[] = [
  "appearance", "density", "high_contrast", "reduced_motion", "larger_text", "spoken_feedback", "speech_rate",
  "input_language", "output_language", "interface_language", "semantic_lock", "knowledge_graph_visible",
]

export const DEFAULT_PREFERENCES: Pick<Preferences, PreferenceKey> = {
  appearance: "light",
  density: "comfortable",
  high_contrast: false,
  reduced_motion: false,
  larger_text: false,
  spoken_feedback: false,
  speech_rate: 1,
  input_language: "en",
  output_language: "en",
  interface_language: "en",
  semantic_lock: true,
  knowledge_graph_visible: true,
}

/**
 * Preferences that are stored but that nothing in this app reads yet. (In effect since M14: the speech rate, used when an object is read aloud,
 * and the Semantic Lock, the starting value of a new document.)
 * Preferences that are stored but that nothing in this app reads yet. The settings page says so next to each,
 * so saving one never implies it does something.
 */
export const NOT_YET_IN_EFFECT: ReadonlySet<PreferenceKey> = new Set<PreferenceKey>([
  "spoken_feedback", "input_language", "output_language", "interface_language", "knowledge_graph_visible",
])

export const LANGUAGE_NAMES: Record<Preferences["input_language"], string> = {
  en: "English", ta: "Tamil", hi: "Hindi", te: "Telugu", ml: "Malayalam", kn: "Kannada",
}

export function pick(p: Preferences): Pick<Preferences, PreferenceKey> {
  const out = {} as Record<string, unknown>
  for (const k of PREFERENCE_KEYS) out[k] = p[k]
  return out as Pick<Preferences, PreferenceKey>
}

/** Puts the preferences that this app implements onto the page: density, contrast, text size and motion. */
export function applyPresentation(root: HTMLElement, p: Pick<Preferences, "density" | "high_contrast" | "larger_text" | "reduced_motion">): void {
  root.dataset.density = p.density
  root.classList.toggle("high-contrast", p.high_contrast)
  root.classList.toggle("large-text", p.larger_text)
  root.classList.toggle("reduce-motion", p.reduced_motion)
}

export function clearPresentation(root: HTMLElement): void {
  delete root.dataset.density
  root.classList.remove("high-contrast", "large-text", "reduce-motion")
}
