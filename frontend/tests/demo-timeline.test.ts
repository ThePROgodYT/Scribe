import { describe, expect, it } from "vitest"
import { TIMELINE_EVENTS, TIMELINE_STEPS, TOTAL_MS, advance, stateAt, stepAt } from "@/lib/demo/timeline"
import { A, SPOT_IDS } from "@/lib/demo/actions"
import { initialState, reducer } from "@/lib/demo/state"
import { STEPS } from "@/lib/demo/steps"
import type { DemoState } from "@/lib/demo/types"

const words = (s: string) => s.trim().split(/\s+/).length

describe("timeline data", () => {
  it("has twelve steps that sum to exactly 150 seconds at 1x and follow each other with no gap", () => {
    expect(TIMELINE_STEPS).toHaveLength(12)
    expect(TIMELINE_STEPS.reduce((n, s) => n + s.duration, 0)).toBe(150_000)
    expect(TOTAL_MS).toBe(150_000)
    TIMELINE_STEPS.forEach((s, i) => {
      expect(s.start).toBe(i === 0 ? 0 : TIMELINE_STEPS[i - 1].start + TIMELINE_STEPS[i - 1].duration)
      expect(s.title).toBe(STEPS[i].title)
    })
  })
  it("every step has a caption and narration at 150 words a minute or slower", () => {
    for (const s of TIMELINE_STEPS) {
      expect(s.caption.length).toBeGreaterThan(5)
      expect(words(s.narration) / (s.duration / 60_000)).toBeLessThanOrEqual(150)
    }
    expect(TIMELINE_STEPS.reduce((n, s) => n + words(s.narration), 0)).toBeLessThanOrEqual(375)
  })
  it("every scripted action is a real action the reducer applies, inside its own step, and every spot is a known control", () => {
    expect(TIMELINE_EVENTS.length).toBeGreaterThan(100)
    const known = new Set(Object.keys(A).length ? SPOT_IDS : [])
    for (const e of TIMELINE_EVENTS) {
      expect(e.at).toBeGreaterThanOrEqual(0)
      expect(e.at).toBeLessThan(TOTAL_MS)
      const s = reducer(stateAt(Math.max(0, e.at - 1)), e.action)
      expect(s).toBeTruthy()
      if (e.action.t === "spot" && e.action.id) expect(known.has(e.action.id as never), e.action.id).toBe(true)
    }
    // actions never leave a step before its own end
    for (const st of TIMELINE_STEPS) for (const e of TIMELINE_EVENTS) if (e.at >= st.start && e.at < st.start + st.duration) expect(stepAt(e.at)).toBe(st.step)
  })
  it("the step in the state is the step of the clock, at every second", () => {
    for (let t = 0; t <= TOTAL_MS; t += 1000) expect(stateAt(t).step).toBe(stepAt(t))
  })
  it("the scripted run really compiles, edits, holds and exports", () => {
    const end = stateAt(TOTAL_MS)
    expect(end.compiled).not.toBeNull()
    expect(end.compileShown).toBe(6)
    expect(end.doc!.graph.massModel).toBe("constant")
    expect(end.lock.held).toHaveLength(1)
    expect(end.lastExport?.kind).toBe("latex")
    expect(end.cmdLog.filter((c) => c.outcome === "applied").length).toBeGreaterThanOrEqual(1)
    expect(end.cmdLog.every((c) => c.outcome !== "refused")).toBe(true)
  })
})

describe("scripted details", () => {
  it("the compiler stages are the owner's six, in order, each with its own real result", async () => {
    const { STAGE_NAMES, compileDemo } = await import("@/lib/demo/model")
    const { SAMPLE_TEXT } = await import("@/lib/demo/extractor")
    expect([...STAGE_NAMES]).toEqual(["Understanding the explanation", "Identifying physics concepts", "Extracting relationships", "Structuring equations", "Preparing academic output", "Checking representations"])
    const st = compileDemo(SAMPLE_TEXT).stages
    expect(st.map((s) => s.name)).toEqual([...STAGE_NAMES])
    expect(st[0].summary).toMatch(/3 sentences/)
    expect(st[1].summary).toMatch(/Force, Mass, Acceleration/)
    expect(st[2].summary).toMatch(/6 statements/)
    expect(st[3].summary).toMatch(/F = m a/)
    expect(st[4].summary).toMatch(/5 editable objects/)
    expect(st[5].summary).toMatch(/Units: passed/)
  })
  it("the eyes-free step edits the equation by command while the screen curtain is on, then turns it off", () => {
    const base = TIMELINE_STEPS[9].start
    const during = stateAt(base + 11000)
    expect(during.eyes.curtain).toBe(true)
    const edit = during.cmdLog.find((c) => c.source === "eyes" && /force as mass times acceleration/.test(c.text))
    expect(edit?.outcome).toBe("applied")
    expect(during.eyes.log.at(-1)).toMatch(/Done. The equation now reads F = m a/)
    const after = stateAt(base + 13500)
    expect(after.eyes.curtain).toBe(false)
    expect(after.eyes.cursor).toBe(1)
  })
  it("the introduction appears line by line and the last seconds are the end card", () => {
    expect([0, 700, 3700, 6700].map((t) => stateAt(t).intro)).toEqual([0, 1, 2, 3])
    expect(stateAt(TIMELINE_STEPS[11].start + 9000).endCard).toBe(false)
    expect(stateAt(146_500).endCard).toBe(true)
    expect(stateAt(TOTAL_MS).endCard).toBe(true)
  })
})

describe("seek and play agree", () => {
  const same = (a: DemoState, b: DemoState) => expect(JSON.stringify(a)).toBe(JSON.stringify(b))
  it("seek(t) equals playing to t, in 33 ms ticks", () => {
    let s = stateAt(0)
    let prev = 0
    for (let t = 33; t <= TOTAL_MS; t += 33) {
      s = advance(s, prev, t)
      prev = t
      if (t % 3003 < 33) same(s, stateAt(t))
    }
    same(s, stateAt(prev))
  })
  it("seek(t) equals playing to t, in whole-step jumps", () => {
    let s = stateAt(0)
    let prev = 0
    for (const st of TIMELINE_STEPS) {
      s = advance(s, prev, st.start + st.duration - 1)
      prev = st.start + st.duration - 1
      same(s, stateAt(prev))
    }
  })
  it("seeking backwards gives the state that forward playing gave", () => {
    const forward = [0, 5000, 30_500, 61_000, 99_000, 120_000, 150_000].map((t) => JSON.stringify(stateAt(t)))
    const backwards = [150_000, 120_000, 99_000, 61_000, 30_500, 5000, 0].map((t) => JSON.stringify(stateAt(t))).reverse()
    expect(backwards).toEqual(forward)
  })
  it("is idempotent: the same t always gives the same state, and calls do not change each other", () => {
    for (const t of [0, 1, 999, 12_345, 44_444, 100_000, 149_999, 150_000]) {
      same(stateAt(t), stateAt(t))
      same(stateAt(t), JSON.parse(JSON.stringify(stateAt(t))))
    }
    const before = JSON.stringify(stateAt(70_000))
    stateAt(10_000)
    expect(JSON.stringify(stateAt(70_000))).toBe(before)
  })
  it("seek at 1 s intervals never throws and clamps outside the range", () => {
    for (let t = -1000; t <= TOTAL_MS + 1000; t += 1000) expect(() => stateAt(t)).not.toThrow()
    same(stateAt(-5), stateAt(0))
    same(stateAt(TOTAL_MS + 99), stateAt(TOTAL_MS))
  })
})

describe("reset", () => {
  it("one reset action returns the exact initial state", () => {
    expect(reducer(stateAt(90_000), A.reset())).toEqual(initialState())
  })
})
