// Playback and file download for the music demo. The sound is WebAudio sine tones,
// one per swara event: plain tones, without gamakas. Nothing here is a verdict.

import { stripPrefix } from '../core/edit';
import { AirStore } from '../core/air/store';
import { PLAYBACK_LABEL, PiecePayload, Tone, pieceNode, toneSchedule } from '../demos/music';
import { toMidi, toMusicXML } from '../demos/musicExport';

interface Playing {
  ctx: AudioContext;
  timer: ReturnType<typeof setTimeout>;
  onEnd: () => void;
}
let playing: Playing | undefined;

export const audioAvailable = (): boolean => typeof window !== 'undefined' && !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

export function stopTones(): void {
  if (!playing) return;
  const p = playing;
  playing = undefined;
  clearTimeout(p.timer);
  try {
    void p.ctx.close();
  } catch {
    /* already closed */
  }
  p.onEnd();
}

/** Plays the tones once. Returns false when the browser has no WebAudio. */
export function playTones(tones: Tone[], onEnd: () => void = () => {}): boolean {
  stopTones();
  if (!audioAvailable() || !tones.length) return false;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor();
  const t0 = ctx.currentTime + 0.08;
  for (const t of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine'; // plain tones: no vibrato, no slides, no gamakas
    osc.frequency.value = t.freq;
    const on = t0 + t.start;
    const off = on + t.dur;
    gain.gain.setValueAtTime(0, on);
    gain.gain.linearRampToValueAtTime(0.22, on + 0.02);
    gain.gain.setValueAtTime(0.22, Math.max(on + 0.02, off - 0.05));
    gain.gain.linearRampToValueAtTime(0, off);
    osc.connect(gain).connect(ctx.destination);
    osc.start(on);
    osc.stop(off + 0.02);
  }
  const end = Math.max(...tones.map((t) => t.start + t.dur));
  playing = { ctx, onEnd, timer: setTimeout(() => stopTones(), (end + 0.3) * 1000) };
  return true;
}

export const isPlaying = (): boolean => !!playing;

export function playPiece(piece: PiecePayload, onEnd?: () => void): boolean {
  return playTones(toneSchedule(piece), onEnd);
}

export type ExportFormat = 'musicxml' | 'midi';

export function exportFile(piece: PiecePayload, format: ExportFormat): { name: string; mime: string; data: BlobPart } {
  const base = piece.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scribe-music';
  return format === 'musicxml'
    ? { name: `${base}.musicxml`, mime: 'application/vnd.recordare.musicxml+xml', data: toMusicXML(piece) }
    : { name: `${base}.mid`, mime: 'audio/midi', data: toMidi(piece) as BlobPart };
}

/** Offers the file to the browser. Returns false where there is no download support (tests, old browsers). */
export function downloadExport(piece: PiecePayload, format: ExportFormat): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const f = exportFile(piece, format);
  const url = URL.createObjectURL(new Blob([f.data], { type: f.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * The voice path for the actions only the browser can do. The engine has already
 * handled the command and said what it is doing; this performs it.
 */
export function performVoiceAction(store: AirStore, input: string, onEnd?: () => void): string | undefined {
  const t = stripPrefix(input).body.replace(/[.?!]+$/, '');
  const piece = pieceNode(store)?.payload;
  if (/^(?:stop|stop playing|stop playback)$/i.test(t)) {
    stopTones();
    return undefined;
  }
  if (!piece) return undefined;
  if (/^(?:play|play (?:the |this )?(?:piece|passage|notation|it|this)|start playback)$/i.test(t)) {
    return playPiece(piece, onEnd) ? undefined : `This browser has no WebAudio, so nothing can be played (${PLAYBACK_LABEL}).`;
  }
  const m = t.match(/^export(?: (?:it|this|the piece|the passage))?(?: as)? (music ?xml|midi)$/i);
  if (m) return downloadExport(piece, /xml/i.test(m[1]) ? 'musicxml' : 'midi') ? undefined : 'This browser cannot save files from here.';
  return undefined;
}
