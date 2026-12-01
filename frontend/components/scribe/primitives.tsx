import Link from "next/link"
import { ArrowUpRight, AudioLines, Check, CircleHelp, Code2, FileText, FlaskConical, FunctionSquare, Globe2, Music2, Orbit, PencilLine } from "lucide-react"
import type { ReactNode } from "react"
import type { SubjectKey } from "@/lib/types"

const subjectIcons: Record<SubjectKey, typeof FunctionSquare> = {
  mathematics: FunctionSquare,
  physics: Orbit,
  chemistry: FlaskConical,
  biology: CircleHelp,
  "computer-science": Code2,
  engineering: Orbit,
  music: Music2,
  humanities: FileText,
  geography: Globe2,
}

export function Brand({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <Link href="/app" className={`inline-flex min-h-11 min-w-11 items-center gap-2.5 rounded-md ${light ? "text-white" : "text-foreground"}`} aria-label="SCRIBE home">
      <span className="grid size-8 place-items-center rounded-[10px] bg-[#4458d6] text-white shadow-sm">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[19px]" fill="none">
          <path d="M16.8 5.2H9.5a3.2 3.2 0 0 0 0 6.4h5a3.2 3.2 0 0 1 0 6.4H6.9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M7.2 5.2h.1M16.8 18h.1" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </span>
      {!compact && <span className="text-[16px] font-semibold tracking-[.15em]">SCRIBE</span>}
    </Link>
  )
}

export function MiniLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`scribe-kicker ${className}`}>{children}</div>
}

export function SubjectMark({ subject, size = "md" }: { subject: SubjectKey; size?: "sm" | "md" | "lg" }) {
  const Icon = subjectIcons[subject]
  const styles: Record<SubjectKey, string> = {
    mathematics: "bg-[#f0efff] text-[#6565c9] dark:bg-[#302e49] dark:text-[#c0baff]",
    physics: "bg-[#eaf2fd] text-[#4d83cb] dark:bg-[#263446] dark:text-[#a3c6f4]",
    chemistry: "bg-[#e9f5f0] text-[#478d78] dark:bg-[#263c34] dark:text-[#9cd6c2]",
    biology: "bg-[#eef5e9] text-[#648f57] dark:bg-[#2d3c29] dark:text-[#b6d99f]",
    "computer-science": "bg-[#edf0f8] text-[#596b9c] dark:bg-[#2b3041] dark:text-[#b7c6f0]",
    engineering: "bg-[#f7f0e8] text-[#b47e4d] dark:bg-[#3e3328] dark:text-[#e0bd91]",
    music: "bg-[#f5edf5] text-[#9a6a96] dark:bg-[#3c2d3b] dark:text-[#d9acd6]",
    humanities: "bg-[#f8eee9] text-[#b8745e] dark:bg-[#41312d] dark:text-[#e6b3a0]",
    geography: "bg-[#e9f4f1] text-[#4b8a80] dark:bg-[#293d39] dark:text-[#a1d0c6]",
  }
  const dimensions = size === "lg" ? "size-12 rounded-[15px]" : size === "sm" ? "size-8 rounded-[10px]" : "size-10 rounded-[12px]"
  return <span className={`grid shrink-0 place-items-center ${dimensions} ${styles[subject]}`} aria-hidden="true"><Icon className={size === "sm" ? "size-4" : "size-[18px]"} strokeWidth={1.7} /></span>
}

export function StatusDot({ label, tone = "blue" }: { label: string; tone?: "blue" | "green" | "amber" | "gray" }) {
  const color = { blue: "bg-[#5267dc]", green: "bg-[#54a27b]", amber: "bg-[#d4a352]", gray: "bg-[#a1a5ab]" }[tone]
  return <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"><i aria-hidden="true" className={`size-1.5 rounded-full ${color}`} />{label}</span>
}

export function TextAction({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="group inline-flex items-center gap-1 text-sm font-medium text-[#4e61d4] hover:text-[#3549c0] focus-visible:rounded-sm dark:text-[#aeb8ff]">{children}<ArrowUpRight className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></Link>
}

export function ObjectTypeIcon({ kind }: { kind: string }) {
  const Icon = kind === "equation" ? FunctionSquare : kind === "code" ? Code2 : kind === "diagram" ? Orbit : kind === "voice" ? AudioLines : PencilLine
  return <Icon className="size-4 text-muted-foreground" strokeWidth={1.7} aria-hidden="true" />
}

export function InlineSuccess({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#438a65]"><Check className="size-3.5" />{children}</span>
}
