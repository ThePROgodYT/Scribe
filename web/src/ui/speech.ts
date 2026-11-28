// Read-back (local TTS via speechSynthesis — works offline where the OS has
// voices) and the L2 in-app recogniser (Web Speech API, the prototype stand-in
// for a proper Indic STT — blueprint §8, status: Proposed).

export interface TtsSettings {
  enabled: boolean;
  rate: number;
  lang: string; // 'en-IN', 'ta-IN', 'hi-IN'
}

export function say(text: string, s: TtsSettings) {
  if (!s.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = s.rate;
  u.lang = s.lang;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang === s.lang) ?? window.speechSynthesis.getVoices().find((v) => v.lang.startsWith(s.lang.slice(0, 2)));
  if (voice) u.voice = voice;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

export function recogniserAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startRecogniser(lang: string, onText: (t: string) => void, onEnd: () => void, onError: (msg: string) => void): () => void {
  const w = window as unknown as Record<string, new () => Rec>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onError('In-app speech is not available in this browser. Use your keyboard’s dictation instead.');
    return () => {};
  }
  const r = new Ctor();
  r.lang = lang;
  r.continuous = true;
  r.interimResults = false;
  r.onresult = (e) => {
    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) onText(res[0].transcript);
    }
  };
  r.onend = onEnd;
  r.onerror = (e) => onError(`Speech recognition: ${e.error}`);
  r.start();
  return () => r.stop();
}
