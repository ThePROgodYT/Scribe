/** Moves focus to an object of the page, or to a part of it when the page has one with that name. Returns false when it is not there. */
export function focusObject(id: string, part?: string): boolean {
  const card = document.querySelector<HTMLElement>(`[data-obj="${CSS.escape(id)}"]`)
  if (!card) return false
  const target = (part ? card.querySelector<HTMLElement>(`[data-part="${CSS.escape(part)}"]`) : null) ?? card.querySelector<HTMLElement>("[data-focus]")
  if (!target) return false
  target.focus()
  target.scrollIntoView?.({ block: "nearest" })
  return true
}

/** The things the keyboard moves between: open questions first, then objects, in page order. */
export function navItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-nav]"))
}
export function focusOf(item: HTMLElement): HTMLElement | null {
  return item.querySelector<HTMLElement>("[data-focus]") ?? item
}
/** Which navigable item holds the focus now (or the one before it in the page when focus is elsewhere), or null. */
export function currentNav(): { item: HTMLElement; index: number; all: HTMLElement[] } | null {
  const all = navItems()
  const at = document.activeElement
  const index = all.findIndex((el) => at instanceof Node && el.contains(at))
  return index < 0 ? null : { item: all[index], index, all }
}
