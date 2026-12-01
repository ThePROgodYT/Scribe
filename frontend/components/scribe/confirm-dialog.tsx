"use client"

import { useEffect, useId, useRef } from "react"
import { createPortal } from "react-dom"

type Props = {
  open: boolean
  title: string
  children: React.ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** Destructive actions start with focus on Cancel. */
  tone?: "danger" | "normal"
  busy?: boolean
  /** The confirm button is off (the dialog cannot do what it offers yet), but Cancel and Escape still work. */
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  /** Called when the element that opened the dialog is gone (a row that disappeared): put focus somewhere sensible. */
  onFocusLost?: () => void
  /** Draw the dialog directly in the page body, so that everything else is inert even when the dialog is used deep inside a card. */
  portal?: boolean
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A real dialog: role, name and description, focus moves in and is trapped, Escape cancels, and focus returns to what
 * opened it. The page behind is inert while it is open.
 */
export function ConfirmDialog({ open, title, children, confirmLabel, cancelLabel = "Cancel", tone = "normal", busy = false, confirmDisabled = false, onConfirm, onCancel, onFocusLost, portal = false }: Props) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const lost = useRef(onFocusLost)
  lost.current = onFocusLost

  useEffect(() => {
    if (!open) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancel.current?.focus()
    const root = box.current?.parentElement?.parentElement
    const siblings = root ? Array.from(root.children).filter((el) => !el.contains(box.current)) : []
    siblings.forEach((el) => el.setAttribute("inert", ""))
    return () => {
      siblings.forEach((el) => el.removeAttribute("inert"))
      const back = opener.current
      if (back && back.isConnected) back.focus()
      else lost.current?.()
    }
  }, [open])

  if (!open) return null
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if (event.key !== "Tab") return
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }
  const node = (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} onKeyDown={onKeyDown} className="w-full max-w-[420px] rounded-2xl border border-border bg-card p-5 shadow-2xl">
        <h2 id={`${id}-t`} className="text-[15px] font-semibold break-words">{title}</h2>
        <div id={`${id}-d`} className="mt-2 text-xs leading-5 text-muted-foreground break-words">{children}</div>
        <div className="mt-5 flex gap-2">
          <button ref={cancel} type="button" onClick={onCancel} disabled={busy} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">{cancelLabel}</button>
          <button type="button" onClick={onConfirm} disabled={busy || confirmDisabled} className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-xs font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 ${tone === "danger" ? "bg-[#b84e4e] hover:bg-[#a23d3d]" : "bg-[#4458d6] hover:bg-[#384bbf]"}`}>{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </div>
  )
  return portal ? createPortal(node, document.body) : node
}
