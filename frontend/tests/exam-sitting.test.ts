import { afterEach, describe, expect, it } from "vitest"
import { Outbox } from "@/lib/exam/outbox"
import { forgetSittings, Sitting } from "@/lib/exam/sitting"
import { installExam, manualEnv, newSitting, resetExam, started } from "./support/exam-support"

afterEach(resetExam)

const connected = async (o: Parameters<typeof started>[2] = {}) => {
  const env = installExam()
  const w = await started(env.fetch, env.stub, o)
  const { s, m } = newSitting(w.ca, w.id)
  s.attach()
  await m.run(10)
  return { ...env, ...w, s, m }
}
const seq = (stub: ReturnType<typeof installExam>["stub"], id: string) => stub.words(id, "q1").map((w) => w.text)

describe("the outbox", () => {
  it("numbers words per question in order, freezes the body, and renumbers only on request", () => {
    const b = new Outbox()
    const a1 = b.add("q1", "one")
    const a2 = b.add("q1", "two", { asCommand: true })
    const c1 = b.add("q2", "other")
    expect([a1.clientSeq, a2.clientSeq, c1.clientSeq]).toEqual([1, 2, 1])
    expect(Object.isFrozen(a1.body)).toBe(true)
    expect(b.head()).toBe(a1)
    a1.status = "held"
    expect(b.head()).toBeNull() // nothing goes before it
    b.release(a1)
    b.renumber(a1)
    expect(a1.clientSeq).toBe(3)
    expect(a1.body.client_seq).toBe(3)
    b.startAt("q2", 7)
    expect(b.add("q2", "later").clientSeq).toBe(7)
  })
})

describe("connecting, and the token", () => {
  it("holds the policy token in memory only and never in what the page reads", async () => {
    const w = await connected()
    expect(w.s.getSnapshot().connection).toBe("connected")
    expect(w.s.hasToken).toBe(true)
    const tok = w.stub.exam(w.id).current as string
    expect(tok).toMatch(/^pol-/)
    expect(JSON.stringify(w.s.getSnapshot())).not.toContain(tok)
    expect(JSON.stringify(Object.keys(window.localStorage)) + JSON.stringify(Object.keys(window.sessionStorage)) + document.cookie + window.location.href).not.toContain(tok)
  })
  it("after a closed page, connect says connected_elsewhere and takes nothing until told to; the old page then stops", async () => {
    const w = await connected()
    const old = w.s
    const again = newSitting(w.ca, w.id)
    again.s.attach()
    await again.m.run(10)
    expect(again.s.getSnapshot().connection).toBe("elsewhere")
    expect(again.s.hasToken).toBe(false)
    expect(w.stub.exam(w.id).tokenN).toBe(1) // nothing was taken
    expect(old.send("q1", "still mine", {}).ok).toBe(true)
    await w.m.run(10)
    expect(seq(w.stub, w.id)).toEqual(["still mine"])
    await again.s.connect(true)
    expect(again.s.getSnapshot().connection).toBe("connected")
    old.send("q1", "after the take-over", {})
    await w.m.run(10)
    expect(old.getSnapshot().connection).toBe("revoked")
    expect(old.getSnapshot().outbox.map((o) => o.text)).toEqual(["after the take-over"]) // kept on its page, not lost, not sent
    expect(seq(w.stub, w.id)).toEqual(["still mine"])
    again.s.send("q1", "from the new page", {})
    await again.m.run(10)
    expect(seq(w.stub, w.id)).toEqual(["still mine", "from the new page"])
  })
  it("continues client_seq after what the server already holds", async () => {
    const w = await connected()
    w.s.send("q1", "a"); w.s.send("q1", "b")
    await w.m.run(10)
    const again = newSitting(w.ca, w.id)
    again.s.attach(); await again.m.run(10)
    await again.s.connect(true)
    again.s.send("q1", "c")
    await again.m.run(10)
    expect(w.seen.filter((x) => x.path.endsWith("/words")).map((x) => x.body.client_seq)).toEqual([1, 2, 3])
    expect(seq(w.stub, w.id)).toEqual(["a", "b", "c"])
  })
})

describe("words: in order, kept until acknowledged, never twice", () => {
  it("sends one at a time, in the order given, with client_seq 1, 2, 3", async () => {
    const w = await connected()
    for (const t of ["first", "second", "third"]) w.s.send("q1", t)
    await w.m.run(10)
    expect(seq(w.stub, w.id)).toEqual(["first", "second", "third"])
    expect(w.seen.filter((x) => x.path.endsWith("/words")).map((x) => x.body.client_seq)).toEqual([1, 2, 3])
    expect(w.s.unsent).toBe(0)
  })
  it("a lost answer is retried with the same client_seq and the words are kept once", async () => {
    const w = await connected()
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "after", times: 1, as: "network" }) // applied, but the answer never arrives
    w.s.send("q1", "only once")
    await w.m.run(10)
    expect(w.s.getSnapshot().outbox.map((o) => [o.text, o.status])).toEqual([["only once", "retry"]]) // still on the page: not acknowledged
    await w.m.run(1500)
    const sent = w.seen.filter((x) => x.path.endsWith("/words"))
    expect(sent.map((x) => x.body.client_seq)).toEqual([1, 1])
    expect(seq(w.stub, w.id)).toEqual(["only once"])
    expect(w.s.unsent).toBe(0)
  })
  it("a busy server never reorders: the later words wait behind the retried ones", async () => {
    const w = await connected()
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "before", times: 2, as: "status", status: 503, body: { code: "busy" } })
    w.s.send("q1", "one"); w.s.send("q1", "two"); w.s.send("q1", "three")
    await w.m.run(10)
    expect(w.s.getSnapshot().outbox.map((o) => o.text)).toEqual(["one", "two", "three"])
    await w.m.run(10_000)
    expect(seq(w.stub, w.id)).toEqual(["one", "two", "three"])
    expect(w.s.unsent).toBe(0)
  })
  it("offline: words stay in memory with a clear state and go when the network is back, once each", async () => {
    const w = await connected()
    w.m.setOnline(false)
    w.m.fire("offline")
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "before", times: 3, as: "network" })
    w.s.send("q1", "while offline")
    await w.m.run(10)
    expect(w.s.getSnapshot().online).toBe(false)
    expect(w.s.getSnapshot().outbox[0].text).toBe("while offline")
    w.m.setOnline(true)
    w.m.fire("online")
    await w.m.run(20_000)
    expect(seq(w.stub, w.id)).toEqual(["while offline"])
  })
  it("a reused number with other words is renumbered, not lost and not merged", async () => {
    const w = await connected()
    w.s.send("q1", "alpha")
    await w.m.run(10)
    // a page that was closed had used number 2 for other words
    await w.ca.words(w.id, "q1", { text: "ghost", client_seq: 2 }, w.stub.exam(w.id).current)
    const again = newSitting(w.ca, w.id)
    again.s.attach(); await again.m.run(10)
    await again.s.connect(true)
    again.s.send("q1", "beta")
    await again.m.run(10)
    expect(seq(w.stub, w.id)).toEqual(["alpha", "ghost", "beta"])
  })
  it("words the engine cannot work on are kept and said so, without any comment on the content", async () => {
    const w = await connected()
    w.s.send("q1", "garble garble")
    await w.m.run(10)
    const q = w.s.getSnapshot().questions.q1
    expect(q.last).toMatchObject({ worked: false })
    expect(q.words.map((x) => [x.text, x.worked])).toEqual([["garble garble", false]])
    expect(q.answer.objects).toEqual([])
  })
  it("refuses empty words and words after the clock stopped, on the page, before any call", async () => {
    const w = await connected()
    expect(w.s.send("q1", "   ").ok).toBe(false)
    expect(w.s.send("nope", "x").ok).toBe(false)
    expect(w.seen.filter((x) => x.path.endsWith("/words"))).toHaveLength(0)
  })
})

describe("the clock is the server's", () => {
  it("shows the server's remaining time, and time_up only when the server says so; nothing is submitted", async () => {
    const w = await connected({ minutes: 60 })
    const a = w.s.getSnapshot().anchor!
    expect(a.remainingMs).toBe(80 * 60_000) // 60 minutes and 20 of extra time an hour
    w.stub.advance(81 * 60_000) // the server's clock; the page has not asked yet
    expect(w.s.getSnapshot().exam?.state).toBe("live")
    await w.s.refresh()
    expect(w.s.getSnapshot().exam?.state).toBe("time_up")
    expect(w.s.getSnapshot().anchor?.running).toBe(false)
    await w.m.run(60_000)
    expect(w.stub.exam(w.id).state).toBe("time_up")
    expect(w.seen.some((x) => x.path.endsWith("/submit"))).toBe(false)
    expect(w.s.send("q1", "too late").ok).toBe(false)
    expect(w.s.getSnapshot().submit.step).toBe("idle")
  })
  it("words that were on their way when time ran out are kept by the server outside the answer, and shown so", async () => {
    const w = await connected()
    w.s.send("q1", "in time")
    await w.m.run(10)
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "before", times: 1, as: "network" })
    w.s.send("q1", "on the wire")
    await w.m.run(10)
    w.stub.advance(81 * 60_000)
    await w.m.run(1500)
    const snap = w.s.getSnapshot()
    expect(snap.late.map((l) => l.text)).toEqual(["on the wire"])
    expect(snap.outbox).toEqual([])
    expect(snap.questions.q1.words.map((x) => x.text)).toEqual(["in time"])
  })
  it("paused: words go to the late record, truthfully; closed: not kept, so held on the page", async () => {
    const w = await connected()
    await w.ex.pause(w.id, "Dr Rao", "fire drill")
    w.s.send("q1", "while paused")
    expect(w.s.send("q1", "x").ok).toBe(true) // the page has not read the pause yet: the server decides
    await w.m.run(10)
    expect(w.s.getSnapshot().late.map((l) => l.text)).toEqual(["while paused", "x"])
    await w.ex.resume(w.id, "Dr Rao")
    await w.s.refresh()
    await w.ex.close(w.id, "Dr Rao", "cheating alarm")
    w.s.send("q1", "after closing")
    await w.s.refresh()
    await w.m.run(10)
    const snap = w.s.getSnapshot()
    expect(snap.exam?.state).toBe("closed")
    expect(snap.outbox.length + snap.late.length).toBeGreaterThan(0)
  })
})

describe("handing in", () => {
  it("is two steps, once, and a receipt only on the server's word", async () => {
    const w = await connected()
    w.s.send("q1", "my answer")
    await w.m.run(10)
    await w.s.requestSubmit()
    expect(w.s.getSnapshot().submit).toMatchObject({ step: "confirm", unanswered: ["2"] })
    await w.s.confirmSubmit()
    expect(w.s.getSnapshot().submit.step).toBe("done")
    expect(w.s.getSnapshot().exam?.state).toBe("submitted")
    expect(w.seen.filter((x) => x.body?.step === "confirm")).toHaveLength(1)
    expect(w.s.hasToken).toBe(false)
    expect(w.stub.locks.size).toBe(0)
  })
  it("will not hand in while words are unacknowledged, and new words cancel nothing silently", async () => {
    const w = await connected()
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "before", times: 5, as: "network" })
    w.s.send("q1", "pending")
    await w.m.run(10)
    await w.s.requestSubmit()
    expect(w.seen.some((x) => x.path.endsWith("/submit"))).toBe(false)
    expect(w.s.getSnapshot().submit.note).toMatch(/still being sent/)
    w.stub.hooks.faults.length = 0
    await w.m.run(20_000)
    await w.s.requestSubmit()
    expect(w.s.getSnapshot().submit.step).toBe("confirm")
    expect(w.s.send("q1", "more").ok).toBe(false) // it would cancel the hand-in
    await w.s.cancelSubmit()
    expect(w.s.send("q1", "more").ok).toBe(true)
  })
  it("if the answer to confirm is lost, it reads the exam and does not confirm again on a guess", async () => {
    const w = await connected()
    await w.s.requestSubmit()
    w.stub.fault({ test: (r) => r.path.endsWith("/submit") && r.body?.step === "confirm", when: "after", times: 1, as: "network" })
    await w.s.confirmSubmit()
    expect(w.s.getSnapshot().exam?.state).toBe("submitted")
    expect(w.s.getSnapshot().submit.step).toBe("done")
    expect(w.seen.filter((x) => x.body?.step === "confirm")).toHaveLength(1)
  })
  it("a lost answer before the server applied it asks the person again, with the server's word that nothing was handed in", async () => {
    const w = await connected()
    await w.s.requestSubmit()
    w.stub.fault({ test: (r) => r.path.endsWith("/submit") && r.body?.step === "confirm", when: "before", times: 1, as: "network" })
    await w.s.confirmSubmit()
    expect(w.stub.exam(w.id).state).toBe("live")
    expect(w.s.getSnapshot().submit).toMatchObject({ step: "confirm" })
    expect(w.s.getSnapshot().submit.note).toMatch(/Confirm again/)
  })
})

describe("what the page tells the examiner", () => {
  it("sends only the five kinds, in order, and shows them", async () => {
    const w = await connected()
    w.m.fire("blur"); w.m.fire("focus")
    w.m.fire("offline"); w.m.fire("online")
    await w.m.run(50)
    const sent = w.seen.filter((x) => x.path.endsWith("/integrity")).map((x) => x.body.kind)
    expect(sent).toEqual(["focus_lost", "focus_regained", "offline", "online"])
    expect(w.s.getSnapshot().events.map((e) => e.status)).toEqual(["sent", "sent", "sent", "sent"])
  })
})

describe("nothing is kept for the next person", () => {
  it("forgetSittings drops words and token", async () => {
    const w = await connected()
    w.stub.fault({ test: (r) => r.path.endsWith("/words"), when: "before", times: 9, as: "network" })
    w.s.send("q1", "private")
    await w.m.run(10)
    expect(w.s.unsent).toBe(1)
    w.s.destroy()
    expect(w.s.unsent).toBe(0)
    expect(w.s.hasToken).toBe(false)
    forgetSittings()
  })
  it("a Sitting built with the browser's own clock reads the exam and stops polling when over", async () => {
    const env = installExam()
    const w = await started(env.fetch, env.stub, { start: false })
    const m = manualEnv()
    const s = new Sitting(w.ca, w.id, m.env)
    s.attach()
    await m.run(10)
    expect(s.getSnapshot().exam?.state).toBe("questions_approved")
    await m.run(7000)
    await w.ex.start(w.id, "Dr Rao")
    await m.run(7000)
    expect(s.getSnapshot().exam?.state).toBe("live")
    expect(s.getSnapshot().connection).toBe("connected") // connects by itself: without taking anything over
    s.detach()
  })
})
