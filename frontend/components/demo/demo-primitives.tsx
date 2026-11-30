"use client"

import { useMemo, type ButtonHTMLAttributes, type ReactNode } from "react"
import katex from "katex"
import { CircleCheck, CircleMinus, Database, Info, TriangleAlert, type LucideIcon } from "lucide-react"
import { STATUS_WORDS, type CheckStatus } from "@/lib/demo/model"
import type { Span } from "@/lib/demo/extractor"

export const spot = (id: string) => ({ "data-spot-id": id })

const STATUS_STYLE: Record<CheckStatus, { icon: LucideIcon; cls: string }> = {
  passed: { icon: CircleCheck, cls: "border-[#9fcfb4] bg-[#eaf6ef] text-[#1d6240] dark:border-[#3f7a5b] dark:bg-[#1f3a2c] dark:text-[#a9e0c0]" },
  problem: { icon: TriangleAlert, cls: "border-[#e2b3a4] bg-[#fdeee9] text-[#8f2f17] dark:border-[#a2573f] dark:bg-[#43241b] dark:text-[#f3b9a6]" },
  "not-checked": { icon: CircleMinus, cls: "border-border bg-muted text-foreground/80" },
  demo: { icon: Database, cls: "border-[#c9c0ea] bg-[#f1eefb] text-[#4b3a96] dark:border-[#5d52a0] dark:bg-[#2c2848] dark:text-[#cbc3f5]" },
  note: { icon: Info, cls: "border-[#e0cf9a] bg-[#fbf5df] text-[#6b4f0c] dark:border-[#8a7335] dark:bg-[#3b3318] dark:text-[#ecd9a0]" },
}
/** A status is always an icon AND words, never colour alone. */
export function StatusBadge({ status, label }: { status: CheckStatus; label?: string }) {
  const { icon: Icon, cls } = STATUS_STYLE[status]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] font-medium leading-none ${cls}`}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {label ?? STATUS_WORDS[status]}
    </span>
  )
}

export function Panel({ title, kicker, actions, children, className = "", id, labelledBy }: { title?: ReactNode; kicker?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; labelledBy?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={`scribe-panel p-4 ${className}`}>
      {(title || kicker || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {kicker && <p className="scribe-kicker !text-[12px]">{kicker}</p>}
            {title && <h3 className="mt-0.5 text-[16px] font-semibold tracking-[-.01em]">{title}</h3>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost"; spotId?: string }
export function Btn({ variant = "secondary", className = "", spotId, ...rest }: BtnProps) {
  const v =
    variant === "primary" ? "bg-[#4458d6] text-white hover:bg-[#384bbf] disabled:bg-[#8e98d8]"
    : variant === "ghost" ? "text-foreground hover:bg-muted"
    : "border border-border bg-card text-foreground hover:bg-muted"
  return <button type="button" {...rest} {...(spotId ? spot(spotId) : {})} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${v} ${className}`} />
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "demo" | "warn" }) {
  const cls = tone === "demo" ? "border-[#c9c0ea] bg-[#f1eefb] text-[#3d2f85] dark:border-[#5d52a0] dark:bg-[#2c2848] dark:text-[#d2cbf7]" : tone === "warn" ? "border-[#e0cf9a] bg-[#fbf5df] text-[#5f4509] dark:border-[#8a7335] dark:bg-[#3b3318] dark:text-[#f0dfa6]" : "border-border bg-muted text-foreground/90"
  return <p className={`rounded-lg border px-3 py-2 text-[13px] leading-5 ${cls}`}>{children}</p>
}

/** Text with marked spans. The mark is bold and underlined as well as tinted. */
export function SourceText({ text, spans, className = "" }: { text: string; spans: Span[]; className?: string }) {
  const parts = useMemo(() => {
    const merged = [...spans].sort((a, b) => a[0] - b[0]).reduce<Span[]>((acc, s) => {
      const last = acc[acc.length - 1]
      if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1])
      else acc.push([s[0], s[1]])
      return acc
    }, [])
    const out: { t: string; hit: boolean }[] = []
    let i = 0
    for (const [a, b] of merged) {
      if (a > i) out.push({ t: text.slice(i, a), hit: false })
      out.push({ t: text.slice(a, b), hit: true })
      i = b
    }
    if (i < text.length) out.push({ t: text.slice(i), hit: false })
    return out
  }, [text, spans])
  return (
    <p className={`text-[14px] leading-6 ${className}`}>
      {parts.map((p, k) => p.hit ? <mark key={k} className="rounded bg-[#dfe3ff] px-0.5 font-semibold text-[#1f2a8a] underline decoration-2 underline-offset-2 dark:bg-[#34396b] dark:text-[#e2e5ff]">{p.t}</mark> : <span key={k}>{p.t}</span>)}
    </p>
  )
}

/** KaTeX for the eye and MathML for assistive technology, from the same LaTeX the core produced. */
export function Equation({ latex, size = "text-[1.5rem]", label }: { latex: string; size?: string; label?: string }) {
  const html = useMemo(() => katex.renderToString(latex, { output: "htmlAndMathml", throwOnError: false, displayMode: true }), [latex])
  return <div role="group" aria-label={label ?? "Equation"} className={`overflow-x-auto py-1 ${size}`} dangerouslySetInnerHTML={{ __html: html }} />
}

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">{label}</label>
      {children}
      {hint && <span className="text-[12px] text-muted-foreground">{hint}</span>}
    </div>
  )
}
export const inputCls = "min-h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px] text-foreground outline-none focus-visible:border-[#7e8be8]"

export function TruthTag({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-1 text-[12px] font-medium text-foreground/80">{children}</span>
}
