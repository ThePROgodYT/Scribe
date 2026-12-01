"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ApiClient } from "@/lib/api/client"
import type { DocumentFull, DocumentSummary } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { describeChanges } from "./diff"
import { errorWords, isAborted } from "./messages"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export type Conflict = {
  /** What the person was doing, in words ("Edit the equation"). */
  label: string
  /** What changed in the document since the page last had it. */
  changes: string[]
  headVersion: number | undefined
  /** Do it again on top of what the document holds now, on purpose. */
  reapply: () => void
  /** Leave the document as it is now. */
  dismiss: () => void
}

export type WriteResult = { ok: true; doc: DocumentFull } | { ok: false; error: ApiError | null; conflict: boolean }
type Run = (doc: DocumentFull) => Promise<DocumentFull | DocumentSummary>
type Load = { status: "loading" } | { status: "ready" } | { status: "not_found" } | { status: "error"; error: ApiError }

const isFull = (r: DocumentFull | DocumentSummary): r is DocumentFull => Array.isArray((r as DocumentFull).objects)

/**
 * One document and everything written to it. Writes are serialised: the next starts after the last one has answered,
 * and takes its base version from what the document is then, so a person's own quick changes never conflict with
 * each other. A real conflict (409 stale_base) loads what the document holds now, says what changed, and keeps the
 * person's change to be applied again on purpose. Nothing is overwritten silently.
 */
export function useDocument(api: ApiClient, id: string) {
  const [load, setLoad] = useState<Load>({ status: "loading" })
  const [doc, setDocState] = useState<DocumentFull | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [message, setMessage] = useState("")
  const [pending, setPending] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const docRef = useRef<DocumentFull | null>(null)
  const tail = useRef<Promise<unknown>>(Promise.resolve())
  const generation = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const setDoc = useCallback((next: DocumentFull | null) => {
    docRef.current = next
    setDocState(next)
  }, [])
  const announce = useCallback((text: string) => setMessage((old) => (old === text ? `${text}​` : text)), [])

  useEffect(() => {
    const mine = ++generation.current
    tail.current = Promise.resolve()
    setDoc(null)
    setConflict(null)
    if (!UUID.test(id)) { setLoad({ status: "not_found" }); return } // not an id this API could have made: no request
    setLoad({ status: "loading" })
    const c = new AbortController()
    api.documents.get(id, c.signal).then(
      (d) => { if (generation.current === mine) { setDoc(d); setLoad({ status: "ready" }) } },
      (e: unknown) => {
        if (generation.current !== mine || isAborted(e)) return
        if (e instanceof ApiError && e.kind === "not_found") setLoad({ status: "not_found" })
        else if (e instanceof ApiError && e.kind === "unauthenticated") setLoad({ status: "loading" })
        else setLoad({ status: "error", error: e instanceof ApiError ? e : new ApiError("protocol", null) })
      },
    )
    return () => c.abort()
  }, [api, id, attempt, setDoc])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  /** Re-reads the document into the page without leaving it (after a conflict, or when the page was wrong about it). */
  const refresh = useCallback(async (): Promise<DocumentFull | null> => {
    try {
      const fresh = await api.documents.get(id)
      if (alive.current) setDoc(fresh)
      return fresh
    } catch (e) {
      if (!isAborted(e)) announce(`The document could not be read again. ${errorWords(e)}`)
      return null
    }
  }, [api, id, setDoc, announce])

  const write = useCallback((label: string, run: Run, opts: { onOk?: (doc: DocumentFull) => void } = {}): Promise<WriteResult> => {
    setPending((n) => n + 1)
    const job = async (): Promise<WriteResult> => {
      const current = docRef.current
      if (!current) return { ok: false, error: null, conflict: false }
      try {
        const result = await run(current)
        const have = docRef.current
        let next: DocumentFull
        if (isFull(result)) next = !have || result.version >= have.version ? result : have
        else next = have && result.version >= have.version ? { ...have, ...result, words: have.words, objects: have.objects, history: have.history } : (have ?? current)
        if (alive.current) setDoc(next)
        setConflict(null)
        opts.onOk?.(next)
        return { ok: true, doc: next }
      } catch (e) {
        if (isAborted(e)) return { ok: false, error: null, conflict: false }
        const error = e instanceof ApiError ? e : new ApiError("protocol", null)
        if (error.kind === "stale_base") {
          const before = docRef.current
          const fresh = await refresh()
          if (fresh && alive.current) {
            const reapply = () => { setConflict(null); void write(label, run, opts) }
            setConflict({ label, changes: describeChanges(before, fresh), headVersion: error.headVersion, reapply, dismiss: () => setConflict(null) })
            announce(`${label} was not saved: the document was changed somewhere else. What changed is listed. Nothing was overwritten.`)
          }
          return { ok: false, error, conflict: true }
        }
        if (error.kind === "in_bin" || error.kind === "nothing_to_undo" || error.kind === "nothing_to_redo") await refresh()
        if (error.kind !== "confirmation_needed") announce(`${label} did not happen. ${errorWords(error)}`) // a question to ask, not a failure
        return { ok: false, error, conflict: false }
      }
    }
    const result = tail.current.then(job, job)
    tail.current = result.finally(() => setPending((n) => n - 1))
    return result
  }, [refresh, setDoc, announce])

  return useMemo(() => ({ load, doc, conflict, message, announce, pending, reload, refresh, write, clearConflict: () => setConflict(null) }), [load, doc, conflict, message, announce, pending, reload, refresh, write])
}

/** A write that makes a new thing: the key (and the first base version) is kept while the answer is unknown, and renewed after a real answer. */
export async function keyed<T>(scope: string, sig: string, doc: DocumentFull, call: (base: number, key: string) => Promise<T>): Promise<T> {
  const intent = intentFor(scope, sig)
  intent.base ??= doc.version
  try {
    const result = await call(intent.base, intent.key)
    settleIntent(scope)
    return result
  } catch (e) {
    if (!outcomeUnknown(e as ApiError)) settleIntent(scope)
    throw e
  }
}
