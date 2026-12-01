"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Dialog } from "@base-ui/react/dialog"
import { Command } from "cmdk"
import { AudioLines, FileText, FilePlus2, Files, GitBranch, GraduationCap, Home, LogOut, Search, Settings2, Sparkles } from "lucide-react"
import { SubjectMark } from "@/components/scribe/primitives"
import { useSession } from "@/components/scribe/session-provider"
import type { DocumentSummary } from "@/lib/api/documents"
import { errorWords, isAborted } from "@/lib/documents/messages"
import { subjectName } from "@/lib/documents/labels"
import { subjects } from "@/lib/subjects"

type CommandPaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const SEARCH_DELAY_MS = 300
export const SEARCH_MIN_CHARS = 2
const RESULTS = 6

const pages = [
  { label: "Home", description: "Your recent documents", href: "/app", icon: Home, keywords: "dashboard overview" },
  { label: "New document", description: "Write a new document in your own words", href: "/app/create", icon: FilePlus2, keywords: "create write start" },
  { label: "Documents", description: "Your library: search, filter, favourites and the bin", href: "/app/documents", icon: Files, keywords: "library files" },
  { label: "Templates", description: "Starting points with questions to think about", href: "/app/templates", icon: Sparkles, keywords: "starting points" },
  { label: "Settings", description: "Your account and preferences", href: "/app/settings", icon: Settings2, keywords: "preferences account profile" },
  { label: "Knowledge graph", description: "Off until you turn it on. Concepts and evidence you keep", href: "/app/knowledge", icon: GitBranch, keywords: "concepts map evidence consent" },
  { label: "Oral defence (experimental)", description: "Practise explaining your own documents. No score", href: "/app/oral-defence", icon: AudioLines, keywords: "practice speaking explain" },
  { label: "Examination (example)", description: "An example page, not connected yet", href: "/app/exam", icon: GraduationCap, keywords: "exam assessment sample" },
]

type Found = { phase: "idle" } | { phase: "searching" } | { phase: "ready"; items: DocumentSummary[] } | { phase: "error"; message: string }

const GROUP = "text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2"
const ITEM = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"

/**
 * Ctrl or Cmd + K. Real things only: pages, the subjects' pages, signing out, and the person's own documents found by title through the
 * documents API (after a pause in typing; the earlier request is stopped; an answer for older text is never shown). cmdk supplies the
 * combobox pattern (input, listbox, options, the active option), so its own filtering is off: the results of the server are not hidden by it.
 */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter()
  const { api, signOut } = useSession()
  const [text, setText] = useState("")
  const [found, setFound] = useState<Found>({ phase: "idle" })
  const call = useRef<AbortController | null>(null)
  const term = text.trim()
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  const [list, setList] = useState<HTMLDivElement | null>(null)

  // cmdk marks the first option selected at once but names it as the input's active option only after the first arrow key, so a screen
  // reader would skip it. The input always names the option that is selected.
  useEffect(() => {
    if (!input || !list) return
    const sync = () => {
      const chosen = list.querySelector<HTMLElement>('[cmdk-item][aria-selected="true"]')
      if (chosen?.id) input.setAttribute("aria-activedescendant", chosen.id)
      else input.removeAttribute("aria-activedescendant")
    }
    sync()
    const watch = new MutationObserver(sync)
    watch.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected"] })
    return () => watch.disconnect()
  }, [input, list])

  useEffect(() => {
    call.current?.abort()
    if (!open || term.length < SEARCH_MIN_CHARS) { setFound({ phase: "idle" }); return }
    setFound({ phase: "searching" })
    const c = new AbortController()
    call.current = c
    const timer = window.setTimeout(() => {
      api.documents.list({ q: term.slice(0, 100), sort: "updated", limit: RESULTS, bin: false }, c.signal).then(
        (page) => { if (!c.signal.aborted) setFound({ phase: "ready", items: page.items }) },
        (e: unknown) => { if (!isAborted(e) && !c.signal.aborted) setFound({ phase: "error", message: errorWords(e) }) },
      )
    }, SEARCH_DELAY_MS)
    return () => { window.clearTimeout(timer); c.abort() }
  }, [api, open, term])

  const change = (next: boolean) => {
    if (!next) { call.current?.abort(); setText(""); setFound({ phase: "idle" }) }
    onOpenChange(next)
  }
  const go = (href: string) => { change(false); router.push(href) }

  const needle = term.toLowerCase()
  const match = (...parts: string[]) => needle === "" || parts.join(" ").toLowerCase().includes(needle)
  const shownPages = useMemo(() => pages.filter((p) => match(p.label, p.description, p.keywords)), [needle]) // eslint-disable-line react-hooks/exhaustive-deps
  const shownSubjects = useMemo(() => subjects.filter((s) => match(s.name, "subject")), [needle]) // eslint-disable-line react-hooks/exhaustive-deps
  const showSignOut = match("sign out", "log out", "account")
  const docs = found.phase === "ready" ? found.items : []
  const staticCount = shownPages.length + shownSubjects.length + (showSignOut ? 1 : 0)
  const message =
    found.phase === "searching" ? "Searching your documents by title…"
    : found.phase === "error" ? `Your documents could not be searched. ${found.message}`
    : found.phase === "ready" ? `${docs.length} ${docs.length === 1 ? "document" : "documents"} and ${staticCount} ${staticCount === 1 ? "page or action" : "pages and actions"} found.`
    : term.length > 0 && term.length < SEARCH_MIN_CHARS ? "Type one more character to search your documents by title."
    : term === "" ? "Type to search your documents by title, or choose a page." : `${staticCount} ${staticCount === 1 ? "page or action" : "pages and actions"} found.`

  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-[2px] transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
        <Dialog.Viewport className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-[12vh] sm:py-[16vh]">
          <Dialog.Popup className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none">
            <Dialog.Title className="sr-only">Search SCRIBE</Dialog.Title>
            <Dialog.Description className="sr-only">Find a page, an action or one of your documents by title. Use the arrow keys to move through the results and Enter to open one. Escape closes this.</Dialog.Description>
            <Command label="Search SCRIBE" loop shouldFilter={false} className="flex flex-col">
              <div className="flex min-h-12 items-center gap-3 border-b border-border px-4">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <Command.Input
                  ref={setInput}
                  autoFocus
                  value={text}
                  onValueChange={setText}
                  placeholder="Search pages and your documents by title…"
                  className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground" aria-hidden="true">Esc</kbd>
              </div>
              <Command.List ref={setList} className="max-h-[min(62vh,420px)] overflow-y-auto p-2" aria-label="Results">
                {docs.length > 0 && (
                  <Command.Group heading="Your documents" className={GROUP}>
                    {docs.map((d) => (
                      <Command.Item key={d.id} value={`document ${d.id}`} onSelect={() => go(`/app/document/${encodeURIComponent(d.id)}`)} className={ITEM}>
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.title}</span><span className="block truncate text-xs text-muted-foreground">{subjectName(d.subject)}</span></span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
                {shownPages.length > 0 && (
                  <Command.Group heading="Pages" className={GROUP}>
                    {shownPages.map((p) => {
                      const Icon = p.icon
                      return (
                        <Command.Item key={p.href} value={`page ${p.href}`} onSelect={() => go(p.href)} className={ITEM}>
                          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1"><span className="block font-medium">{p.label}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{p.description}</span></span>
                        </Command.Item>
                      )
                    })}
                  </Command.Group>
                )}
                {shownSubjects.length > 0 && (
                  <Command.Group heading="Subjects" className={GROUP}>
                    {shownSubjects.map((s) => (
                      <Command.Item key={s.id} value={`subject ${s.id}`} onSelect={() => go(`/app/subjects/${s.id}`)} className={ITEM}>
                        <SubjectMark subject={s.id} size="sm" />
                        <span>{s.name}</span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
                {showSignOut && (
                  <Command.Group heading="Account" className={GROUP}>
                    <Command.Item value="action sign-out" onSelect={() => { change(false); void signOut() }} className={ITEM}>
                      <LogOut className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="font-medium">Sign out</span>
                    </Command.Item>
                  </Command.Group>
                )}
              </Command.List>
              <p role="status" data-palette-status className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">{message}</p>
            </Command>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
