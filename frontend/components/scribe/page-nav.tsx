"use client"

import { useCallback, useEffect } from "react"
import { ChevronDown, ChevronUp, MapPin } from "lucide-react"
import { currentNav, focusOf, navItems } from "@/lib/documents/focus"

const BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"

/**
 * Keyboard and button movement between the questions and the objects (everything marked data-nav), and "Where am I".
 * Alt with the up or down arrow does the same as the buttons. Nothing moves by itself.
 */
export function PageNav({ announce, count, questions }: { announce: (text: string) => void; count: number; questions: number }) {
  const move = useCallback((delta: 1 | -1) => {
    const all = navItems()
    if (all.length === 0) { announce("There are no objects or questions to move between."); return }
    const cur = currentNav()
    const index = cur ? Math.min(Math.max(cur.index + delta, 0), all.length - 1) : delta > 0 ? 0 : all.length - 1
    const el = all[index]
    focusOf(el)?.focus()
    el.scrollIntoView?.({ block: "nearest" })
    announce(`${el.dataset.where ?? "Item"}. Item ${index + 1} of ${all.length}.`)
  }, [announce])
  const where = useCallback(() => {
    const cur = currentNav()
    const all = navItems()
    if (!cur) announce(`You are not on an object or a question. There ${all.length === 1 ? "is" : "are"} ${all.length} to move between, including ${questions} ${questions === 1 ? "question" : "questions"}. Use Next to start.`)
    else announce(`You are on ${cur.item.dataset.where ?? "an item"}. Item ${cur.index + 1} of ${all.length}.`)
  }, [announce, questions])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === "ArrowDown") { e.preventDefault(); move(1) }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1) }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  }, [move])
  if (count === 0 && questions === 0) return null
  return (
    <div role="group" aria-label="Move around the document" className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => move(-1)} className={BTN}><ChevronUp className="size-3.5" aria-hidden="true" />Previous object or question</button>
      <button type="button" onClick={() => move(1)} className={BTN}><ChevronDown className="size-3.5" aria-hidden="true" />Next object or question</button>
      <button type="button" onClick={where} className={BTN}><MapPin className="size-3.5" aria-hidden="true" />Where am I</button>
      <span className="text-[11px] text-muted-foreground">Alt with the up or down arrow does the same.</span>
    </div>
  )
}
