// The candidate's microphone (L2): the Web Speech API as the prototype stand-in. Unlike the practice
// view's recogniser it uses resultIndex, so a final result is handed over once and never again.

type Result = { isFinal: boolean; 0: { transcript: string } };
interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

export const micAvailable = (): boolean => {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
};

export function startMic(lang: string, onText: (t: string) => void, onEnd: () => void, onError: (m: string) => void): () => void {
  const w = window as unknown as Record<string, new () => Rec>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onError('In-app speech is not available in this browser. Use the keyboard, or your keyboard\'s own dictation.');
    return () => {};
  }
  const r = new Ctor();
  r.lang = lang;
  r.continuous = true;
  r.interimResults = false;
  r.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(e.results[i][0].transcript);
  };
  r.onend = onEnd;
  r.onerror = (e) => onError(`Speech recognition: ${e.error}`);
  r.start();
  return () => r.stop();
}
