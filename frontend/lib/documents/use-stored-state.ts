"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "@/components/scribe/session-provider"
import { draftKey, getDraft, setDraft } from "@/lib/draft-store"

/**
 * State that is also kept, while it differs from `initial`, in this tab's memory under the signed-in user's id
 * (lib/draft-store.ts). A session that ends keeps it for the same user; another user never sees it; an explicit
 * sign-out drops it. `restored` is true when the value came from an earlier unsaved edit.
 */
export function useStoredState<T>(slot: string, initial: T, same: (a: T, b: T) => boolean = (a, b) => JSON.stringify(a) === JSON.stringify(b)) {
  const { session } = useSession()
  const key = draftKey(session?.userId ?? "none", slot)
  const initialRef = useRef(initial)
  const sameRef = useRef(same)
  const [value, setValue] = useState<T>(() => {
    const saved = getDraft(key)
    return "value" in saved ? (saved.value as T) : initial
  })
  const restored = useRef("value" in getDraft(key))
  const keyRef = useRef(key)
  keyRef.current = key
  useEffect(() => {
    setDraft(key, sameRef.current(value, initialRef.current) ? {} : { value })
  }, [key, value])
  const reset = useCallback(() => {
    setValue(initialRef.current)
    setDraft(keyRef.current, {})
    restored.current = false
  }, [])
  const dirty = !same(value, initial)
  return { value, setValue, reset, dirty, restored: restored.current }
}
