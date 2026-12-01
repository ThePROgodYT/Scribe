"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ApiClient } from "@/lib/api/client"
import { toSummary, type DocumentSummary, type ListQuery } from "@/lib/api/documents"
import { ApiError } from "@/lib/api/errors"
import { intentFor, outcomeUnknown, settleIntent } from "@/lib/api/intent"
import { errorWords, isAborted } from "./messages"

export type LibraryFilters = { q: string; subject: string; favourite: boolean; bin: boolean; from: string; to: string; sort: "created" | "updated" }
export const NO_FILTERS: LibraryFilters = { q: "", subject: "", favourite: false, bin: false, from: "", to: "", sort: "created" }
export const PAGE_SIZE = 20

/** A day typed as YYYY-MM-DD, as the start of that day here, with its offset (the API wants one). */
export function startOfDay(day: string, plusDays = 0): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + plusDays)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

export function toListQuery(f: LibraryFilters, cursor?: string | null): ListQuery {
  const q = f.q.trim()
  return {
    limit: PAGE_SIZE,
    sort: f.sort,
    bin: f.bin,
    ...(cursor ? { cursor } : {}),
    ...(f.subject ? { subject: f.subject } : {}),
    ...(f.favourite ? { favourite: true } : {}),
    ...(q ? { q: q.slice(0, 100) } : {}),
    ...(startOfDay(f.from) ? { updatedFrom: startOfDay(f.from) } : {}),
    ...(startOfDay(f.to, 1) ? { updatedTo: startOfDay(f.to, 1) } : {}), // "to" is a day, and the API's end is exclusive
  }
}

export const hasFilters = (f: LibraryFilters) => !!(f.q.trim() || f.subject || f.favourite || f.from || f.to)

/** Items with the same id appear once: the first one stays where it is. */
export function mergePage(have: DocumentSummary[], next: DocumentSummary[]): DocumentSummary[] {
  const seen = new Set(have.map((d) => d.id))
  const out = [...have]
  for (const d of next) if (!seen.has(d.id)) { seen.add(d.id); out.push(d) }
  return out
}

type Status = "loading" | "ready" | "error"
type State = { status: Status; items: DocumentSummary[]; next: string | null; error: ApiError | null; more: "idle" | "loading" | "error"; moreError: ApiError | null }
const INITIAL: State = { status: "loading", items: [], next: null, error: null, more: "idle", moreError: null }

/**
 * The library list, its paging and its row actions. Rules:
 *  - an answer that belongs to an older filter (or an older reload) is dropped, never shown;
 *  - pages are merged by id, so no document is listed twice;
 *  - only the favourite is optimistic, and it is rolled back to what the server last confirmed if the last try fails;
 *    other actions wait for the server, then the row changes.
 */
export function useLibrary(api: ApiClient, filters: LibraryFilters, userId: string) {
  const [state, setState] = useState<State>(INITIAL)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [attempt, setAttempt] = useState(0)
  const generation = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const itemsRef = useRef<DocumentSummary[]>([])
  itemsRef.current = state.items
  const key = useMemo(() => JSON.stringify(toListQuery(filters)), [filters])
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  const announce = useCallback((text: string) => setMessage((old) => (old === text ? `${text}​` : text)), [])

  useEffect(() => {
    const mine = ++generation.current
    controller.current?.abort()
    const c = new AbortController()
    controller.current = c
    setState(INITIAL)
    api.documents
      .list(toListQuery(filtersRef.current), c.signal)
      .then((page) => {
        if (generation.current !== mine) return
        setState({ ...INITIAL, status: "ready", items: mergePage([], page.items), next: page.next_cursor })
      })
      .catch((e: unknown) => {
        if (generation.current !== mine || isAborted(e)) return
        setState({ ...INITIAL, status: "error", error: e instanceof ApiError ? e : new ApiError("protocol", null) })
      })
    return () => c.abort()
  }, [api, key, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  const loadingMore = useRef(false)
  const loadMore = useCallback(async () => {
    const cursor = state.next
    if (!cursor || loadingMore.current) return
    loadingMore.current = true
    const mine = generation.current
    setState((s) => ({ ...s, more: "loading", moreError: null }))
    try {
      const page = await api.documents.list(toListQuery(filtersRef.current, cursor), controller.current?.signal)
      if (generation.current !== mine) return
      setState((s) => ({ ...s, more: "idle", items: mergePage(s.items, page.items), next: page.next_cursor }))
    } catch (e) {
      if (generation.current !== mine || isAborted(e)) return
      setState((s) => ({ ...s, more: "error", moreError: e instanceof ApiError ? e : new ApiError("protocol", null) }))
    } finally {
      loadingMore.current = false
    }
  }, [api, state.next])

  // --- rows -------------------------------------------------------------------------------------------------------
  const known = useRef(new Map<string, { version: number; favourite: boolean }>())
  const pendingFavs = useRef(new Map<string, number>())
  const tails = useRef(new Map<string, Promise<unknown>>())
  const patchItem = useCallback((id: string, change: Partial<DocumentSummary>) => setState((s) => ({ ...s, items: s.items.map((d) => (d.id === id ? { ...d, ...change } : d)) })), [])
  const removeItem = useCallback((id: string) => setState((s) => ({ ...s, items: s.items.filter((d) => d.id !== id) })), [])
  const setBusyFor = (id: string, on: boolean) => setBusy((old) => { const n = new Set(old); if (on) n.add(id); else n.delete(id); return n })
  const versionOf = (id: string) => known.current.get(id)?.version ?? itemsRef.current.find((d) => d.id === id)?.version ?? 1

  /** Re-reads one row after "changed somewhere else", so the next try starts from what the server has. */
  const refresh = useCallback(async (id: string) => {
    try {
      const fresh = await api.documents.get(id)
      known.current.set(id, { version: fresh.version, favourite: fresh.favourite })
      if (!!fresh.deleted_at !== filtersRef.current.bin) removeItem(id)
      else patchItem(id, toSummary(fresh))
    } catch (e) {
      if (e instanceof ApiError && e.kind === "not_found") removeItem(id)
    }
  }, [api, patchItem, removeItem])

  const asked = useRef(new Map<string, boolean>()) // what the person last asked for, known at once (a render may not have happened yet)
  const toggleFavourite = useCallback((doc: DocumentSummary) => {
    const id = doc.id
    const want = !(asked.current.get(id) ?? doc.favourite)
    asked.current.set(id, want)
    if (!known.current.has(id)) known.current.set(id, { version: doc.version, favourite: doc.favourite })
    pendingFavs.current.set(id, (pendingFavs.current.get(id) ?? 0) + 1)
    patchItem(id, { favourite: want })
    const settle = () => {
      const left = (pendingFavs.current.get(id) ?? 1) - 1
      pendingFavs.current.set(id, left)
      if (left === 0) asked.current.delete(id)
    }
    const job = async () => {
      let tries = 0
      for (;;) {
        try {
          const done = await api.documents.patch(id, versionOf(id), { favourite: want })
          known.current.set(id, { version: done.version, favourite: done.favourite })
          settle()
          patchItem(id, { version: done.version, updated_at: done.updated_at, ...(pendingFavs.current.get(id) === 0 ? { favourite: done.favourite } : {}) })
          if (pendingFavs.current.get(id) === 0) announce(`${doc.title} ${done.favourite ? "added to" : "removed from"} favourites.`)
          return
        } catch (e) {
          if (e instanceof ApiError && e.kind === "stale_base" && tries++ === 0) { await refresh(id); continue } // "set it to X" can safely be asked again
          settle()
          if (pendingFavs.current.get(id) === 0) {
            patchItem(id, { favourite: known.current.get(id)?.favourite ?? doc.favourite }) // back to what the server last said
            if (!isAborted(e)) announce(`Could not change the favourite of ${doc.title}. It is back as it was. ${errorWords(e)}`)
          }
          return
        }
      }
    }
    const tail = (tails.current.get(id) ?? Promise.resolve()).then(job)
    tails.current.set(id, tail)
  }, [api, announce, patchItem, refresh])

  /** Runs one action on one row, with the row marked busy; returns true when the server did it. */
  const act = useCallback(async (doc: DocumentSummary, run: (base: number) => Promise<void>, done: string): Promise<boolean> => {
    if (busy.has(doc.id)) return false
    setBusyFor(doc.id, true)
    try {
      await run(versionOf(doc.id))
      announce(done)
      return true
    } catch (e) {
      if (isAborted(e)) return false
      if (e instanceof ApiError && e.kind === "stale_base") { await refresh(doc.id); announce(`${doc.title} was changed somewhere else, so nothing was done. It has been refreshed. Try again if you still want to.`) }
      else if (e instanceof ApiError && (e.kind === "in_bin" || e.kind === "not_in_bin")) { await refresh(doc.id); announce(`${e.message} It has been refreshed.`) }
      else if (e instanceof ApiError && e.kind === "not_found") { removeItem(doc.id); announce(`${doc.title} no longer exists.`) }
      else announce(`Not done. ${errorWords(e)}`)
      return false
    } finally {
      setBusyFor(doc.id, false)
    }
  }, [busy, announce, refresh, removeItem])

  const rename = useCallback((doc: DocumentSummary, title: string) =>
    act(doc, async (base) => {
      const s = await api.documents.patch(doc.id, base, { title })
      known.current.set(doc.id, { version: s.version, favourite: s.favourite })
      patchItem(doc.id, { ...s })
    }, `Renamed to ${title.trim()}.`), [act, api, patchItem])

  const toBin = useCallback((doc: DocumentSummary) =>
    act(doc, async (base) => {
      await api.documents.bin(doc.id, base)
      removeItem(doc.id)
    }, `${doc.title} moved to the bin. It can be restored from the bin.`), [act, api, removeItem])

  const restore = useCallback((doc: DocumentSummary) =>
    act(doc, async (base) => {
      await api.documents.restore(doc.id, base)
      removeItem(doc.id)
    }, `${doc.title} restored.`), [act, api, removeItem])

  const remove = useCallback((doc: DocumentSummary) =>
    act(doc, async (base) => {
      await api.documents.remove(doc.id, base)
      removeItem(doc.id)
    }, `${doc.title} deleted for good.`), [act, api, removeItem])

  /** A copy is one new thing: its key is kept while the answer is unknown, and a new copy gets a new key. */
  const duplicate = useCallback(async (doc: DocumentSummary): Promise<DocumentSummary | null> => {
    const scope = `${userId}:duplicate:${doc.id}`
    const intent = intentFor(scope, doc.id)
    intent.base ??= versionOf(doc.id)
    let copy: DocumentSummary | null = null
    const ok = await act(doc, async () => {
      try {
        copy = toSummary(await api.documents.duplicate(doc.id, intent.base as number, intent.key))
        settleIntent(scope)
      } catch (e) {
        if (!outcomeUnknown(e as ApiError)) settleIntent(scope)
        throw e
      }
    }, `A copy of ${doc.title} was made.`)
    const made = copy as DocumentSummary | null
    if (ok && made) {
      const f = filtersRef.current
      if (!f.bin && !f.q.trim() && !f.favourite && !f.from && !f.to && (!f.subject || f.subject === made.subject)) setState((s) => ({ ...s, items: mergePage([made], s.items) }))
    }
    return ok ? made : null
  }, [act, api, userId])

  return { state, message, announce, busy, reload, loadMore, toggleFavourite, rename, toBin, restore, remove, duplicate }
}
