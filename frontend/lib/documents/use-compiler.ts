"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ApiClient } from "@/lib/api/client"
import type { Compilation, CompilerStatus, DecisionKind, Done, Transformation } from "@/lib/api/compiler"
import type { ApiObject, DocumentFull } from "@/lib/api/documents"
import { isAborted } from "./messages"
import { objectLabel } from "./objects"
import { keyed, type WriteResult } from "./use-document"

type Ctl = {
  doc: DocumentFull | null
  write: (label: string, run: (doc: DocumentFull) => Promise<DocumentFull>, opts?: { onOk?: (doc: DocumentFull) => void }) => Promise<WriteResult>
  announce: (text: string) => void
}
export type Marks = { changed: ReadonlySet<string>; rechecked: ReadonlySet<string> }
const NONE_IDS: ReadonlySet<string> = new Set()
const NONE: Marks = { changed: new Set(), rechecked: new Set() }
export type ActResult = WriteResult & { done: Done | null }

/** What a `Done` changed, in words, by the object's own name. */
export function describeDone(done: Done, objects: ApiObject[], before: ApiObject[] = []): string {
  const byId = new Map(objects.map((o) => [o.id, o]))
  const was = new Map(before.map((o) => [o.id, o]))
  const names = (ids: string[]) => ids.map((i) => (byId.has(i) ? objectLabel(byId.get(i)!) : "an object that is no longer there")).join(", ")
  const out: string[] = []
  const gone = done.changed.filter((i) => !byId.has(i))
  const changed = done.changed.filter((i) => byId.has(i))
  if (changed.length) out.push(`Changed: ${names(changed)}.`)
  if (gone.length) out.push(`Removed: ${gone.map((i) => (was.has(i) ? objectLabel(was.get(i)!) : "an object")).join(", ")}.`)
  if (done.rechecked.length) out.push(`Checked again: ${names(done.rechecked)}.`)
  return out.join(" ")
}

/**
 * The compiler for one document: what the engine says now (status, compilation, transformations) and every call that changes
 * something. Each call goes through the document's serialised `write` (base version, conflict and "apply again" rules of M13), and
 * the ones that make something new carry an Idempotency-Key kept while the answer is unknown (`keyed`). Nothing here invents progress:
 * a call is "working" or it is not.
 */
export function useCompiler(api: ApiClient, ctl: Ctl, id: string, userId: string) {
  const doc = ctl.doc
  const [status, setStatus] = useState<CompilerStatus | null>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [compilation, setCompilation] = useState<Compilation | null>(null)
  const [transformations, setTransformations] = useState<Transformation[]>([])
  const [problem, setProblem] = useState(false)
  const [marks, setMarks] = useState<Marks>(NONE)
  const [working, setWorking] = useState<string | null>(null)
  const [alert, setAlert] = useState("")
  const [back, setBack] = useState<ReadonlySet<string>>(NONE_IDS)
  const removed = useRef<Set<string>>(new Set()) // ids of objects that left the document since this page opened (by hand, by a command or by undo)
  const seen = useRef<Set<string> | null>(null)
  const [last, setLast] = useState<{ label: string; took_ms: number | null } | null>(null)
  const known = useRef<number | null>(null) // the version of the document that `compilation` is right for
  const generation = useRef(0)
  const alive = useRef(new AbortController())
  const questions = useRef<Set<string>>(new Set())
  useEffect(() => {
    const c = new AbortController()
    alive.current = c
    return () => c.abort()
  }, [id])

  useEffect(() => {
    const c = new AbortController()
    setStatus(null)
    setStatusFailed(false)
    api.compiler.status(c.signal).then(setStatus, (e: unknown) => { if (!isAborted(e)) setStatusFailed(true) })
    return () => c.abort()
  }, [api])

  const loadTransformations = useCallback(async (mine: number) => {
    try {
      const items = await api.compiler.transformations(id, alive.current.signal)
      if (generation.current === mine) setTransformations(items)
    } catch (e) {
      if (!isAborted(e) && generation.current === mine) setTransformations([])
    }
  }, [api, id])

  useEffect(() => {
    if (!doc) return
    const now = new Set(doc.objects.map((o) => o.id))
    if (seen.current) for (const i of seen.current) if (!now.has(i)) removed.current.add(i)
    for (const i of now) removed.current.delete(i)
    seen.current = now
  }, [doc])

  const version = doc?.version ?? null
  useEffect(() => {
    if (version === null || known.current === version) return
    const mine = ++generation.current
    const c = new AbortController()
    api.compiler.compilation(id, c.signal).then(
      (got) => {
        if (generation.current !== mine) return
        known.current = version
        setCompilation(got)
        setProblem(false)
        questions.current = new Set(got.questions.map((q) => `${q.object_id}|${q.text}`))
        void loadTransformations(mine)
      },
      (e: unknown) => { if (!isAborted(e) && generation.current === mine) setProblem(true) },
    )
    return () => c.abort()
  }, [api, id, version, loadTransformations])

  const apply = useCallback((done: Done) => {
    const mine = ++generation.current
    known.current = done.document.version
    setCompilation(done.compilation)
    setProblem(false)
    setMarks({ changed: new Set(done.changed), rechecked: new Set(done.rechecked) })
    setBack(NONE_IDS)
    const fresh = done.compilation.questions.filter((q) => !questions.current.has(`${q.object_id}|${q.text}`))
    questions.current = new Set(done.compilation.questions.map((q) => `${q.object_id}|${q.text}`))
    if (fresh.length) setAlert((old) => { const t = `A question needs your answer: ${fresh[0].text}${fresh.length > 1 ? ` (and ${fresh.length - 1} more)` : ""}`; return old === t ? `${t}​` : t })
    void loadTransformations(mine)
  }, [loadTransformations])

  /** One compiler call through the document's write queue. `onDone` runs for each time it succeeds (also when applied again after a conflict). */
  const act = useCallback(async (label: string, call: (d: DocumentFull, signal: AbortSignal) => Promise<Done>, onDone?: (done: Done, doc: DocumentFull, before: DocumentFull | null) => void): Promise<ActResult> => {
    let got: Done | null = null
    let was: DocumentFull | null = null
    setLast(null) // what was marked by the last action that worked stays marked when a later one is refused
    setWorking(label)
    try {
      const r = await ctl.write(label, async (d) => { was = d; got = await call(d, alive.current.signal); return got.document }, {
        onOk: (next) => { if (got) { apply(got); setLast({ label, took_ms: got.took_ms }); onDone?.(got, next, was) } },
      })
      return { ...r, done: r.ok ? got : null }
    } finally {
      setWorking(null)
    }
  }, [ctl, apply])

  const said = (done: Done) => {
    const w = done.compilation.words.at(-1)
    return w?.say ? `${w.say} ` : ""
  }

  const compile = useCallback((again: boolean) =>
    act(again ? "Compile again" : "Compile", (d, signal) => api.compiler.compile(id, d.version, { signal }), (done, _d, before) => {
      // an object taken away by hand comes back when the words still say it: say so, and why
      let backText = ""
      const had = new Set((before?.objects ?? []).map((o) => o.id))
      const back = done.document.objects.filter((o) => !had.has(o.id) && removed.current.has(o.id))
      if (back.length) {
        setBack(new Set(back.map((o) => o.id)))
        backText = `Back from your words: ${back.map(objectLabel).join(", ")}. You removed ${back.length === 1 ? "it" : "them"} by hand, but your words still say ${back.length === 1 ? "it" : "so"}, so compiling made ${back.length === 1 ? "it" : "them"} again. `
      }
      const n = done.document.objects.length
      ctl.announce(`${backText}Compiled${done.took_ms !== null ? ` in ${done.took_ms} milliseconds` : ""}. ${n} ${n === 1 ? "object" : "objects"}. ${done.compilation.questions.length ? `${done.compilation.questions.length} ${done.compilation.questions.length === 1 ? "question needs" : "questions need"} your answer.` : "No open questions."}`)
    }), [act, api, id, ctl])

  const validate = useCallback(() =>
    act("Check again", (d, signal) => api.compiler.validate(id, d.version, { signal }), (done, _d, before) => ctl.announce(`Checked again. ${describeDone(done, done.document.objects, before?.objects) || "Nothing changed."}`)), [act, api, id, ctl])

  const setLock = useCallback((on: boolean) =>
    act(on ? "Turn Semantic Lock on" : "Turn Semantic Lock off", (d, signal) => api.compiler.lock(id, d.version, on, { signal }), () => ctl.announce(on ? "Semantic Lock is on. Every wording change waits for your decision." : "Semantic Lock is off. Edits that keep the meaning are applied; the rest wait for your decision.")), [act, api, id, ctl])

  const edit = useCallback((objectId: string, text: string, confirm: boolean) =>
    act("Command", (d, signal) => keyed(`${userId}:${id}:edit:${objectId}`, JSON.stringify({ text, confirm }), d, (base, key) => api.compiler.edit(id, objectId, base, text, confirm, key, { signal })), (done, _d, before) => {
      const what = describeDone(done, done.document.objects, before?.objects)
      ctl.announce(`${said(done)}${what || "Nothing else changed."}`.trim())
    }), [act, api, id, userId, ctl])

  const answer = useCallback((objectId: string, a: { reading: 1 | 2 } | { text: string }) =>
    act("Answer", (d, signal) => keyed(`${userId}:${id}:answer:${objectId}`, JSON.stringify(a), d, (base, key) => api.compiler.answer(id, objectId, base, a, key, { signal })), (done, _d, before) => {
      ctl.announce(`${said(done)}${describeDone(done, done.document.objects, before?.objects)}`.trim() || "Your answer was recorded.")
    }), [act, api, id, userId, ctl])

  const polish = useCallback(() =>
    act("Polish", (d, signal) => keyed(`${userId}:${id}:polish`, "polish", d, (base, key) => api.compiler.polish(id, base, key, { signal })), (done, _d, before) => {
      ctl.announce(`${said(done)}${describeDone(done, done.document.objects, before?.objects)}`.trim() || "The simulated polish found nothing to change.")
    }), [act, api, id, userId, ctl])

  const decide = useCallback((tid: string, decision: DecisionKind, reading?: number) =>
    act("Decision", (d, signal) => keyed(`${userId}:${id}:decide:${tid}`, JSON.stringify({ decision, reading }), d, (base, key) => api.compiler.decide(id, tid, base, decision, reading, key, { signal })), (done, _d, before) => {
      ctl.announce(`${said(done)}${describeDone(done, done.document.objects, before?.objects)}`.trim() || `Decision recorded: ${decision}.`)
    }), [act, api, id, userId, ctl])

  const askAi = useCallback((objectId: string) =>
    act("Ask an AI", (d, signal) => keyed(`${userId}:${id}:ai:${objectId}`, "ai", d, (base, key) => api.compiler.askAi(id, objectId, base, key, { signal })), () =>
      ctl.announce("The AI's readings are held for your decision. They are labelled as an AI's and are not checked.")), [act, api, id, userId, ctl])

  return useMemo(() => ({
    status, statusFailed, compilation, transformations, problem, marks, working, alert, last, back,
    compile, validate, setLock, edit, answer, polish, decide, askAi, clearMarks: () => setMarks(NONE),
  }), [status, statusFailed, compilation, transformations, problem, marks, working, alert, last, back, compile, validate, setLock, edit, answer, polish, decide, askAi])
}
export type CompilerCtl = ReturnType<typeof useCompiler>
