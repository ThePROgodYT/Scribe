// The presentation clock. It holds the time t in milliseconds of the timeline. Wall time only ever enters through tick(dt),
// which the animation-frame loop calls in normal playback. In capture mode nothing calls tick: seek(ms) is the only way t moves.
import { TIMELINE_STEPS, TOTAL_MS, stepAt } from "@/lib/demo/timeline"

export const SPEEDS = [0.75, 1, 1.25, 1.5] as const
type Listener = () => void
const clampT = (t: number) => Math.min(TOTAL_MS, Math.max(0, t))
const stepEnd = (step: number) => TIMELINE_STEPS[step].start + TIMELINE_STEPS[step].duration

export class PresentationClock {
  t = 0
  playing = false
  speed = 1
  /** when off, playback pauses at the end of each step and waits for Next */
  autoAdvance = true
  private listeners = new Set<Listener>()
  /** bumps whenever anything (time, play state, speed) changes: the snapshot for useSyncExternalStore */
  version = 0

  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  getVersion = () => this.version
  private emit() { this.version++; this.listeners.forEach((l) => l()) }

  seek(ms: number) { const t = clampT(ms); if (t !== this.t) { this.t = t; this.emit() } else this.emit() }
  play() { if (this.t >= TOTAL_MS) this.t = 0; this.playing = true; this.emit() }
  pause() { this.playing = false; this.emit() }
  toggle() { if (this.playing) this.pause(); else this.play() }
  setSpeed(x: number) { this.speed = x; this.emit() }
  setAutoAdvance(on: boolean) { this.autoAdvance = on; this.emit() }
  restart() { this.t = 0; this.emit() }
  jump(step: number) { this.seek(TIMELINE_STEPS[Math.min(11, Math.max(0, step))].start) }
  next() { const s = stepAt(this.t); if (s < 11) this.jump(s + 1); else this.seek(TOTAL_MS) }
  previous() { const s = stepAt(this.t); if (this.t - TIMELINE_STEPS[s].start > 1500 || s === 0) this.jump(s); else this.jump(s - 1) }

  /** Playback only. dt is wall-clock milliseconds since the last frame. */
  tick(dt: number) {
    if (!this.playing) return
    let next = this.t + Math.max(0, dt) * this.speed
    const s = stepAt(this.t)
    if (!this.autoAdvance && next >= stepEnd(s) && s < 11) {
      this.t = stepEnd(s) - 1
      this.playing = false
      this.emit()
      return
    }
    if (next >= TOTAL_MS) { next = TOTAL_MS; this.playing = false }
    this.t = next
    this.emit()
  }
}
