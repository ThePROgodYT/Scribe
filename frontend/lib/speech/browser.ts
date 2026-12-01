/**
 * The browser's own speech features, used only on a click:
 *  - speechSynthesis reads text aloud (it never starts by itself; the text is always shown too);
 *  - SpeechRecognition (Web Speech API) puts what it hears into a box for the person to check. In Chrome the audio may go to the
 *    browser vendor's speech service. SCRIBE never claims speech input where this is not available, and never sends what it hears.
 */
export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined"

export function speak(text: string, rate: number, lang?: string): boolean {
  if (!canSpeak()) return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.rate = Math.min(Math.max(rate, 0.5), 2)
  if (lang) u.lang = lang
  window.speechSynthesis.speak(u)
  return true
}
export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel()
}

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null
  onerror: ((e: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type RecognitionCtor = new () => Recognition
const ctor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}
export const canListen = () => ctor() !== null

const BCP47: Record<string, string> = { en: "en-US", ta: "ta-IN", hi: "hi-IN", te: "te-IN", ml: "ml-IN", kn: "kn-IN" }
export const recognitionLang = (doc: string) => BCP47[doc] ?? "en-US"

export type Listening = { stop: () => void }
/** Starts the browser's recognition once. `onText` gets each final piece of text; `onEnd` says why it ended (an error code, or null). */
export function listen(lang: string, onText: (text: string) => void, onEnd: (error: string | null) => void): Listening | null {
  const C = ctor()
  if (!C) return null
  const r = new C()
  r.lang = lang
  r.continuous = false
  r.interimResults = false
  r.maxAlternatives = 1
  let error: string | null = null
  r.onresult = (e) => {
    for (let i = 0; i < e.results.length; i++) {
      const alt = e.results[i]?.[0]
      if (alt && typeof alt.transcript === "string" && alt.transcript.trim()) onText(alt.transcript.trim())
    }
  }
  r.onerror = (e) => { error = typeof e.error === "string" ? e.error.slice(0, 40) : "error" }
  r.onend = () => onEnd(error)
  try { r.start() } catch { return null }
  return { stop: () => { try { r.stop() } catch { /* already ended */ } } }
}
