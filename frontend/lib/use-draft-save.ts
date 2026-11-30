"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ApiError } from "@/lib/api/errors"
import { getDraft, setDraft } from "@/lib/draft-store"

export type SavePhase = "idle" | "saving" | "saved" | "error" | "offline" | "conflict"

export type Conflict<T, K extends keyof T> = {
  /** What the user had changed and tried to save. */
  mine: Partial<Pick<T, K>>
  /** What the record holds now (already loaded into the page). */
  current: T
}

type Options<T extends { version: number }, K extends keyof T> = {
  /** The record as the server last gave it. */
  server: T
  patch: (baseVersion: number, changes: Partial<Pick<T, K>>, signal?: AbortSignal) => Promise<T>
  reload: (signal?: AbortSignal) => Promise<T>
  /** Called with every newer copy of the record (after a save, and after a conflict reload). */
  onServer: (next: T) => void
  /** Keeps unsaved edits in this tab's memory under this key (it must contain the user id), so they survive a re-sign-in. */
  persistKey?: string
}

/**
 * Edits kept apart from the saved record, saved with the version they were based on.
 *  - Saving never discards an edit unless the server took it.
 *  - On "changed elsewhere" (409) the current record is loaded, the user's edits are NOT applied over it, and
 *    they are offered back (`reapply`) to be saved again on purpose.
 *  - Offline, timeout or 503: the edits stay, and the message says so.
 */
export function useDraftSave<T extends { version: number }, K extends keyof T>({ server, patch, reload, onServer, persistKey }: Options<T, K>) {
  const [edits, setEdits] = useState<Partial<Pick<T, K>>>({})
  const loadedKey = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!persistKey) return
    if (loadedKey.current !== persistKey) {
      loadedKey.current = persistKey
      const saved = getDraft(persistKey) as Partial<Pick<T, K>>
      if (Object.keys(saved).length > 0) {
        setEdits((current) => ({ ...saved, ...current })) // this user's earlier unsaved edits, from before the session ended
        return
      }
    }
    setDraft(persistKey, edits as Record<string, unknown>)
  }, [persistKey, edits])
  const [phase, setPhase] = useState<SavePhase>("idle")
  const [message, setMessage] = useState("")
  const [problem, setProblem] = useState<ApiError | null>(null)
  const [conflict, setConflict] = useState<Conflict<T, K> | null>(null)

  const serverRef = useRef(server)
  serverRef.current = server
  const editsRef = useRef(edits)
  editsRef.current = edits
  const busy = useRef(false)
  const phaseIsSaving = useRef(false)
  phaseIsSaving.current = phase === "saving"
  const controller = useRef<AbortController | null>(null)
  useEffect(() => {
    controller.current = new AbortController()
    return () => controller.current?.abort() // a save that is still running is cancelled when the page goes away
  }, [])

  const value = useCallback(<P extends K>(key: P): T[P] => (key in editsRef.current ? (editsRef.current[key] as T[P]) : serverRef.current[key]), [])

  const set = useCallback(<P extends K>(key: P, next: T[P]) => {
    setEdits((current) => {
      const copy = { ...current }
      if (Object.is(next, serverRef.current[key])) delete copy[key]
      else copy[key] = next
      return copy
    })
    setProblem(null)
    setPhase((p) => (p === "saving" ? p : "idle"))
    setMessage((m) => (phaseIsSaving.current ? m : ""))
  }, [])
  const dropSaved = (snapshot: Partial<Pick<T, K>>) =>
    setEdits((current) => {
      const copy = { ...current }
      for (const key of Object.keys(snapshot) as K[]) if (Object.is(copy[key], snapshot[key])) delete copy[key]
      return copy
    })

  const save = useCallback(async () => {
    const snapshot = { ...editsRef.current }
    if (busy.current || Object.keys(snapshot).length === 0) return
    busy.current = true
    setPhase("saving")
    setMessage("Saving…")
    setConflict(null)
    setProblem(null)
    const signal = controller.current?.signal
    try {
      const next = await patch(serverRef.current.version, snapshot, signal)
      onServer(next)
      dropSaved(snapshot)
      setPhase("saved")
      setMessage("Saved.")
    } catch (e) {
      const error = e instanceof ApiError ? e : null
      if (error?.kind === "aborted") return
      if (error?.kind === "stale_base") {
        try {
          const current = await reload(signal)
          onServer(current)
          setConflict({ mine: snapshot, current })
          dropSaved(snapshot) // the page now shows the current values; the user's are kept in `conflict`
          setPhase("conflict")
          setMessage("Not saved. These settings were changed somewhere else, so the current values are shown. Your changes are listed below; nothing was overwritten.")
        } catch (again) {
          if (again instanceof ApiError && again.kind === "aborted") return
          setPhase("offline")
          setMessage("Not saved. This was changed somewhere else and the current values could not be loaded. Your changes are still here; try again.")
        }
      } else if (error?.retryable) {
        setPhase("offline")
        setMessage(`Not saved. ${error.message} Your changes are still here; try again.`)
      } else if (error?.kind === "unauthenticated") {
        setPhase("error")
        setMessage("Not saved. Your session has ended; you will be asked to sign in again.")
      } else {
        setProblem(error)
        setPhase("error")
        setMessage(`Not saved. ${error?.message ?? "Something went wrong."} Your changes are still here.`)
      }
    } finally {
      busy.current = false
    }
  }, [patch, reload, onServer])

  const discard = useCallback(() => {
    setEdits({})
    setConflict(null)
    setPhase("idle")
    setMessage("")
  }, [])

  /** Puts the user's own changes back on top of the current values, to be saved again on purpose. */
  const reapply = useCallback(() => {
    if (!conflict) return
    const next: Partial<Pick<T, K>> = {}
    for (const key of Object.keys(conflict.mine) as K[]) {
      if (!Object.is(conflict.mine[key], serverRef.current[key])) next[key] = conflict.mine[key]
    }
    setEdits(next)
    setConflict(null)
    setPhase("idle")
    setMessage("Your changes are back on the page. Save to apply them to the current settings.")
  }, [conflict])

  return { value, set, edits, dirty: Object.keys(edits).length > 0, phase, message, problem, conflict, save, discard, reapply }
}
