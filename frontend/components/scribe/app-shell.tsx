"use client"

import { usePathname, useRouter } from "next/navigation"
import Link from "next/link"
import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { AudioLines, Download, FilePlus2, Files, GitBranch, GraduationCap, Home, Menu, Moon, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, Search, LogOut, Settings2, Share2, Sparkles, Sun, X } from "lucide-react"
import { Brand, SubjectMark } from "@/components/scribe/primitives"
import { useTheme } from "@/components/scribe/theme-provider"
import { useAccount } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import { CommandPalette } from "@/components/scribe/command-palette"
import { ExportTargetProvider, useExportTarget } from "@/components/scribe/export-target"
import { subjects } from "@/lib/subjects"

const navigation = [
  { label: "Home", href: "/app", icon: Home },
  { label: "My workspace", href: "/app/create", icon: Sparkles },
  { label: "Documents", href: "/app/documents", icon: Files },
  { label: "Templates", href: "/app/templates", icon: FilePlus2 },
]
const learning = [
  { label: "Knowledge graph", href: "/app/knowledge", icon: GitBranch },
  { label: "Oral defence", href: "/app/oral-defence", icon: AudioLines },
  { label: "Examination", href: "/app/exam", icon: GraduationCap },
]
const pathTitles: Record<string, string> = {
  "/app": "Home", "/app/create": "New academic document", "/app/documents": "Documents", "/app/templates": "Templates", "/app/knowledge": "Knowledge graph", "/app/oral-defence": "Oral defence", "/app/exam": "Examination workspace", "/app/settings": "Settings",
  "/app/subjects/mathematics": "Mathematics", "/app/subjects/physics": "Physics", "/app/subjects/chemistry": "Chemistry", "/app/subjects/biology": "Biology", "/app/subjects/computer-science": "Computer science", "/app/subjects/engineering": "Engineering", "/app/subjects/music": "Music", "/app/subjects/humanities": "Languages & humanities", "/app/subjects/geography": "Geography",
}

/**
 * Pages that show the person's own saved data, or only what is true today (the subject pages and the templates say what SCRIBE reads and
 * link to the real list and form), the knowledge graph and oral defence (M15A). Only the examination page still shows an example and keeps the "Sample data" notice.
 */
export function isConnectedPath(pathname: string): boolean {
  return pathname === "/app" || pathname === "/app/documents" || pathname === "/app/create" || pathname === "/app/settings" || pathname === "/app/templates" || pathname === "/app/knowledge" || pathname === "/app/oral-defence" || pathname.startsWith("/app/document/") || pathname.startsWith("/app/subjects/")
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return <ExportTargetProvider><Shell>{children}</Shell></ExportTargetProvider>
}

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const exportTarget = useExportTarget()
  const router = useRouter()
  const { theme, setTheme } = useTheme()
  const { me } = useAccount()
  const { session, signOut } = useSession()
  const [profileOpen, setProfileOpen] = useState(false)
  const profileName = me?.display_name || me?.email || session?.email || "Your account"
  const profileEmail = me?.email ?? session?.email ?? null
  const initials = (profileName.trim().slice(0, 2) || "?").toUpperCase()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const [toast, setToast] = useState("")

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        setCommandPaletteOpen((isOpen) => !isOpen)
      }
    }

    window.addEventListener("keydown", handleShortcut)
    return () => window.removeEventListener("keydown", handleShortcut)
  }, [])

  const connected = isConnectedPath(pathname)
  const pageTitle = pathTitles[pathname] ?? (pathname.includes("/document/") ? "Document editor" : "Workspace")
  const currentSubject = pathname.split("/").at(-1) ?? ""

  const notify = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(""), 2800)
  }
  const navLink = (item: { label: string; href: string; icon: typeof Home }) => {
    const active = pathname === item.href || (item.href !== "/app" && pathname.startsWith(`${item.href}/`))
    const Icon = item.icon
    return <Link key={item.href} href={item.href} onClick={() => setMobileNav(false)} aria-current={active ? "page" : undefined} title={collapsed ? item.label : undefined} className={`flex h-11 items-center gap-3 rounded-[10px] px-3 text-[13px] transition-colors ${active ? "bg-white font-medium text-foreground shadow-[0_1px_2px_rgba(20,22,30,.05)] dark:bg-[#2a2d2b]" : "text-muted-foreground hover:bg-black/[.035] hover:text-foreground dark:hover:bg-white/[.05]"}`}>
      <Icon className="size-[17px] shrink-0" strokeWidth={1.7} />{!collapsed && <span>{item.label}</span>}
    </Link>
  }

  return <div className="scribe-shell flex min-h-screen bg-background">
    <aside className={`scribe-sidebar fixed inset-y-0 left-0 z-40 flex flex-col border-r transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-screen ${collapsed ? "w-[76px]" : "w-[248px]"} ${mobileNav ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`} aria-label="Main navigation">
      <div className={`flex items-center ${collapsed ? "min-h-[68px] flex-col justify-center py-1" : "h-[68px] justify-between px-5"}`}><Brand compact={collapsed} /><button onClick={() => setCollapsed(!collapsed)} className="hidden size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 lg:flex" aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}>{collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}</button><button onClick={() => setMobileNav(false)} className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden" aria-label="Close navigation"><X className="size-4" /></button></div>
      <div className={`px-3 pb-4 ${collapsed ? "px-3" : "px-4"}`}><Link href="/app/create" aria-label="New document" className={`flex h-11 w-full items-center justify-start gap-2 rounded-[10px] bg-[#4458d6] px-3 text-white hover:bg-[#384bbf] ${collapsed ? "justify-center px-0" : ""}`}><Plus className="size-4" />{!collapsed && <><span>New document</span></>}</Link></div>
      <nav className="scribe-scrollbar flex-1 overflow-y-auto px-3 pb-3" aria-label="Workspace">
        <p className={`mb-2 px-3 pt-2 text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground ${collapsed ? "sr-only" : ""}`}>Workspace</p>
        <div className="flex flex-col gap-1">{navigation.map(navLink)}</div>
        <p className={`mb-2 mt-7 px-3 text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground ${collapsed ? "sr-only" : ""}`}>Learn & review</p>
        <div className="flex flex-col gap-1">{learning.map(navLink)}</div>
        {!collapsed && <><p className="mb-2 mt-7 px-3 text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Subjects</p><div className="flex flex-col gap-1">{subjects.map((subject) => {
          const active = pathname === `/app/subjects/${subject.id}`
          return <Link key={subject.id} href={`/app/subjects/${subject.id}`} onClick={() => setMobileNav(false)} aria-current={active ? "page" : undefined} className={`flex h-11 items-center gap-2.5 rounded-[9px] px-3 text-[12px] transition-colors ${active ? "bg-white font-medium text-foreground dark:bg-[#2a2d2b]" : "text-muted-foreground hover:bg-black/[.035] hover:text-foreground dark:hover:bg-white/[.05]"}`}><SubjectMark subject={subject.id} size="sm" /><span className="truncate">{subject.name}</span></Link>
        })}</div><Link href="/app/settings" className="mt-8 flex h-11 items-center gap-3 rounded-[10px] px-3 text-[13px] text-muted-foreground hover:bg-black/[.035] hover:text-foreground"><Settings2 className="size-[17px]" />Settings</Link></>}
      </nav>
      <div className={`relative border-t border-border p-3 ${collapsed ? "flex justify-center" : ""}`} onKeyDown={(event) => { if (event.key === "Escape") setProfileOpen(false) }}><button type="button" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} aria-haspopup="true" className={`flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-black/[.035] dark:hover:bg-white/[.05] ${collapsed ? "justify-center" : ""}`} aria-label={`Account menu for ${profileName}${collapsed ? "" : ` ${profileEmail ?? "Signed in"}`}`}><span aria-hidden="true" data-initials={initials} className="grid size-8 shrink-0 place-items-center rounded-full bg-[#e7e9f7] text-xs font-semibold text-[#4e5fc9] before:content-[attr(data-initials)] dark:bg-[#31364f] dark:text-[#c4caff]" />{!collapsed && <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-medium">{profileName}</span>{" "}<span className="block truncate text-xs text-muted-foreground">{profileEmail ?? "Signed in"}</span></span>}{!collapsed && <MoreHorizontal className="size-4 text-muted-foreground" />}</button>{profileOpen && <div role="group" aria-label="Account" className="absolute inset-x-3 bottom-[calc(100%-4px)] z-50 rounded-xl border border-border bg-card p-2 shadow-lg"><p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{profileEmail ?? "Signed in"}</p><Link href="/app/settings" onClick={() => { setProfileOpen(false); setMobileNav(false) }} className="flex h-9 items-center gap-2 rounded-lg px-2 text-[12px] hover:bg-muted"><Settings2 className="size-4" />Settings</Link><button type="button" onClick={() => void signOut()} className="flex h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[12px] hover:bg-muted"><LogOut className="size-4" />Sign out</button></div>}</div>
    </aside>
    <CommandPalette open={commandPaletteOpen} onOpenChange={setCommandPaletteOpen} />

    {mobileNav && <button className="fixed inset-0 z-30 bg-black/30 lg:hidden" aria-label="Close navigation overlay" onClick={() => setMobileNav(false)} />}
    <main className="min-w-0 flex-1">
      <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between gap-3 border-b border-border/80 bg-background/95 px-4 backdrop-blur-sm sm:px-6 xl:px-8">
        <div className="flex min-w-0 items-center gap-3"><button onClick={() => setMobileNav(true)} className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted lg:hidden" aria-label="Open navigation"><Menu className="size-[18px]" /></button><div className="min-w-0"><div className="hidden text-xs text-muted-foreground sm:block">Workspace <span className="px-1 text-muted-foreground">/</span> <span className="text-foreground/70">{pageTitle}</span></div><h1 className="truncate text-[14px] font-semibold tracking-[-.01em] sm:mt-0.5">{pageTitle}</h1></div></div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2"><button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} className="hidden size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted sm:flex">{theme === "dark" ? <Sun className="size-4"/> : <Moon className="size-4"/>}</button><button type="button" onClick={() => setCommandPaletteOpen(true)} aria-label="Search" aria-keyshortcuts="Control+K Meta+K" title="Search pages and your documents (Ctrl K or Command K)" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"><Search className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Search</span></button><button type="button" aria-disabled="true" onClick={() => notify("Sharing is not available yet: documents are private to your account.")} aria-label="Share (not available yet)" title="Not available yet: documents are private to your account" className="hidden size-11 items-center justify-center rounded-lg text-muted-foreground sm:flex"><Share2 className="size-4" /></button><button type="button" aria-disabled={exportTarget ? undefined : "true"} onClick={() => (exportTarget ? exportTarget.open() : notify("Open a document to export it."))} aria-label={exportTarget ? `Export ${exportTarget.title}` : "Export (open a document first)"} title={exportTarget ? "Export this document as a file" : "Open a document to export it"} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs ${exportTarget ? "border-border text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2" : "border-dashed border-border text-muted-foreground"}`}><Download className="size-3.5" /><span className="hidden sm:inline">Export</span></button><button onClick={() => router.push("/app/settings")} aria-label="Open settings" data-initials={initials} className="ml-1 grid size-11 place-items-center rounded-full border border-border bg-card text-xs font-semibold text-muted-foreground before:content-[attr(data-initials)]" /></div>
      </header>
      {pathname.startsWith("/app/subjects/") && <div className="border-b border-border/70 px-4 py-2.5 sm:px-6 xl:px-8"><label className="sr-only" htmlFor="subject-shortcut">Choose subject workspace</label><select id="subject-shortcut" className="scribe-select h-11 border-0 bg-transparent py-1 pl-0 text-xs text-muted-foreground" value={subjects.some((s) => s.id === currentSubject) ? currentSubject : "physics"} onChange={(event) => router.push(`/app/subjects/${event.target.value}`)}>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></div>}
      <div className="mx-auto max-w-[1600px] px-4 pb-24 pt-6 sm:px-6 sm:pt-8 xl:px-8">{!connected && <p className="mx-auto mb-4 max-w-[1500px] rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Sample data. This page is an example: what it shows is not yours and is not worked out from your documents, and nothing you do on it is saved.</p>}{children}</div>
      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-border bg-background/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 backdrop-blur-lg lg:hidden">{[{ href: "/app", label: "Home", icon: Home }, { href: "/app/create", label: "Create", icon: FilePlus2 }, { href: "/app/documents", label: "Docs", icon: Files }, { href: "/app/knowledge", label: "Graph", icon: GitBranch }, { href: "/app/settings", label: "More", icon: Menu }].map((item) => { const Icon = item.icon; const active = pathname === item.href; return <Link href={item.href} key={item.href} className={`flex flex-col items-center gap-1 py-1 text-xs ${active ? "text-[#4e61d4] dark:text-[#aeb8ff]" : "text-muted-foreground"}`} aria-current={active ? "page" : undefined}><Icon className="size-[18px]" strokeWidth={active ? 2 : 1.6} />{item.label}</Link> })}</nav>
    </main>

    <AnimatePresence>{toast && <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} role="status" className="fixed bottom-20 left-1/2 z-[70] -translate-x-1/2 rounded-full border border-border bg-card px-4 py-2.5 text-xs font-medium shadow-lg lg:bottom-6">{toast}</motion.div>}</AnimatePresence>
  </div>
}
