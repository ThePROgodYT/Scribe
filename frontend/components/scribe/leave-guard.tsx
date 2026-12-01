"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/scribe/confirm-dialog"

/**
 * While `active`, closing or reloading the tab asks first (the browser's own question), and a click on an in-app link
 * opens a dialog instead of leaving. Unsaved words are also kept in this tab's memory (use-stored-state), so leaving
 * inside the app does not lose them, but a reload does.
 */
export function LeaveGuard({ active, what = "words that are not saved" }: { active: boolean; what?: string }) {
  const router = useRouter()
  const [target, setTarget] = useState<string | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!active) return
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    const click = (event: MouseEvent) => {
      if (!activeRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      event.preventDefault()
      event.stopPropagation()
      setTarget(`${url.pathname}${url.search}${url.hash}`)
    }
    window.addEventListener("beforeunload", beforeUnload)
    document.addEventListener("click", click, true)
    return () => {
      window.removeEventListener("beforeunload", beforeUnload)
      document.removeEventListener("click", click, true)
    }
  }, [active])

  return (
    <ConfirmDialog
      open={target !== null}
      title="Leave this page?"
      confirmLabel="Leave"
      cancelLabel="Stay"
      onCancel={() => setTarget(null)}
      onConfirm={() => {
        const to = target
        setTarget(null)
        if (to) router.push(to)
      }}
    >
      You have {what}. They stay in this tab until you sign out or close it, but they are not saved to your account.
    </ConfirmDialog>
  )
}
