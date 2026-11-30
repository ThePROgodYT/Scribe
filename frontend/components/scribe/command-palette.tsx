"use client"

import { useRouter } from "next/navigation"
import { Dialog } from "@base-ui/react/dialog"
import { Command } from "cmdk"
import { AudioLines, Files, FilePlus2, GitBranch, GraduationCap, Home, Search, Settings2, Sparkles } from "lucide-react"
import { SubjectMark } from "@/components/scribe/primitives"
import { subjects } from "@/lib/mock-data"

type CommandPaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const destinations = [
  { label: "Home", description: "Return to your workspace overview", href: "/app", icon: Home, keywords: "dashboard overview" },
  { label: "New document", description: "Start a new academic document", href: "/app/create", icon: FilePlus2, keywords: "create workspace" },
  { label: "Documents", description: "Browse and organize your documents", href: "/app/documents", icon: Files, keywords: "library files" },
  { label: "Templates", description: "Explore academic document templates", href: "/app/templates", icon: Sparkles, keywords: "examples" },
  { label: "Knowledge graph", description: "Review connected concepts", href: "/app/knowledge", icon: GitBranch, keywords: "concepts map" },
  { label: "Oral defence", description: "Practice explaining your work", href: "/app/oral-defence", icon: AudioLines, keywords: "practice speaking" },
  { label: "Examination", description: "Open the examination workspace", href: "/app/exam", icon: GraduationCap, keywords: "exam assessment" },
  { label: "Settings", description: "Manage workspace preferences", href: "/app/settings", icon: Settings2, keywords: "preferences" },
]

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter()

  const navigate = (href: string) => {
    onOpenChange(false)
    router.push(href)
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[80] bg-black/40 backdrop-blur-[2px] transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Viewport className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-[12vh] sm:py-[16vh]">
          <Dialog.Popup className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none">
            <Dialog.Title className="sr-only">Search workspace</Dialog.Title>
            <Dialog.Description className="sr-only">Find a page or action, then press Enter to open it.</Dialog.Description>
            <Command label="Search workspace" loop className="flex flex-col">
              <div className="flex h-12 items-center gap-3 border-b border-border px-4">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <Command.Input
                  autoFocus
                  placeholder="Search pages and actions..."
                  className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
              </div>
              <Command.List className="max-h-[min(62vh,420px)] overflow-y-auto p-2">
                <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">No matching pages or actions.</Command.Empty>
                <Command.Group heading="Workspace" className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2">
                  {destinations.map((destination) => {
                    const Icon = destination.icon
                    return (
                      <Command.Item
                        key={destination.href}
                        value={`${destination.label} ${destination.description} ${destination.keywords}`}
                        onSelect={() => navigate(destination.href)}
                        className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
                      >
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{destination.label}</span>
                          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{destination.description}</span>
                        </span>
                      </Command.Item>
                    )
                  })}
                </Command.Group>
                <Command.Separator className="my-2 h-px bg-border" />
                <Command.Group heading="Subjects" className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2">
                  {subjects.map((subject) => (
                    <Command.Item
                      key={subject.id}
                      value={`${subject.name} ${subject.shortName} subject workspace`}
                      onSelect={() => navigate(`/app/subjects/${subject.id}`)}
                      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
                    >
                      <SubjectMark subject={subject.id} size="sm" />
                      <span>{subject.name}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
              <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
                <span>Navigate to a page or subject</span>
                <span className="flex items-center gap-2"><kbd className="rounded border border-border bg-muted px-1.5 py-0.5">↑</kbd><kbd className="rounded border border-border bg-muted px-1.5 py-0.5">↓</kbd><span>select</span><kbd className="rounded border border-border bg-muted px-1.5 py-0.5">↵</kbd></span>
              </div>
            </Command>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
