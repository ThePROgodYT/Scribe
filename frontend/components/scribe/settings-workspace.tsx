"use client"

import { useEffect, useState } from "react"
import { useTheme } from "@/components/scribe/theme-provider"
import { Check, Eye, Languages, LockKeyhole, RotateCcw, Settings2, ShieldCheck, Sun, Type, Volume2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MiniLabel } from "@/components/scribe/primitives"

function PreferenceSwitch({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0"><div><p className="text-[11px] font-medium">{label}</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">{description}</p></div><button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={`relative h-[21px] w-[38px] shrink-0 rounded-full transition-colors ${checked ? "bg-[#5266d6]" : "bg-[#c5c8cd] dark:bg-[#555956]"}`}><span className={`absolute top-[3px] size-[15px] rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[20px]" : "translate-x-[3px]"}`}/></button></div>
}

export function SettingsWorkspace() {
  const { theme, setTheme } = useTheme()
  const [density, setDensity] = useState("Comfortable")
  const [highContrast, setHighContrast] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [largerText, setLargerText] = useState(false)
  const [spokenFeedback, setSpokenFeedback] = useState(false)
  const [speechRate, setSpeechRate] = useState("1")
  const [inputLanguage, setInputLanguage] = useState("English")
  const [outputLanguage, setOutputLanguage] = useState("English")
  const [interfaceLanguage, setInterfaceLanguage] = useState("English")
  const [semanticLock, setSemanticLock] = useState(true)
  const [graphVisible, setGraphVisible] = useState(true)
  const [confirmReset, setConfirmReset] = useState(false)
  const [notice, setNotice] = useState("")

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle("high-contrast", highContrast)
    root.classList.toggle("large-text", largerText)
    root.dataset.density = density.toLowerCase()
  }, [highContrast, largerText, density])

  const reset = () => {
    setDensity("Comfortable")
    setHighContrast(false)
    setReducedMotion(false)
    setLargerText(false)
    setSpokenFeedback(false)
    setSpeechRate("1")
    setInputLanguage("English")
    setOutputLanguage("English")
    setInterfaceLanguage("English")
    setSemanticLock(true)
    setGraphVisible(true)
    setTheme("light")
    setConfirmReset(false)
    setNotice("Local preferences and sample settings were reset.")
    window.setTimeout(() => setNotice(""), 2600)
  }

  return <div className="mx-auto max-w-[1050px]"><div className="mb-6"><MiniLabel>Make SCRIBE work for you</MiniLabel><h2 className="mt-2 text-[26px] font-semibold tracking-[-.04em]">Settings</h2><p className="mt-1.5 text-sm text-muted-foreground">These preferences apply to this frontend demonstration only.</p></div><div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)]"><nav aria-label="Settings sections" className="scribe-panel flex h-fit gap-1 overflow-x-auto p-2 lg:flex-col">{[["Appearance", Sun], ["Accessibility", Eye], ["Language", Languages], ["Privacy", LockKeyhole], ["Account", Settings2]].map(([label, Icon]) => { const Component = Icon as typeof Sun; return <a key={label as string} href={`#${String(label).toLowerCase()}`} className="flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"><Component className="size-4"/>{label as string}</a> })}</nav><div className="flex flex-col gap-4"><section id="appearance" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Sun className="size-4 text-[#6777d8]"/><h3 className="text-sm font-semibold">Appearance</h3></div><p className="mt-1 text-[10px] text-muted-foreground">Choose how SCRIBE looks on this device.</p><fieldset className="mt-4"><legend className="sr-only">Color theme</legend><div className="grid grid-cols-3 gap-2">{[["light", "Light", "bg-[#fafaf8]"], ["dark", "Dark", "bg-[#202321]"], ["system", "System", "bg-gradient-to-r from-[#fafaf8] to-[#202321]"]].map(([value, label, swatch]) => <button type="button" key={value} aria-pressed={theme === value} onClick={() => setTheme(value as "light" | "dark" | "system")} className={`rounded-xl border p-2 text-left ${theme === value ? "border-[#9ea8e8] bg-[#f8f8ff] dark:bg-[#282b41]" : "border-border hover:bg-muted/40"}`}><span className={`mb-2 block h-12 rounded-lg border border-border ${swatch}`}/><span className="text-[10px] font-medium">{label}</span></button>)}</div></fieldset><div className="mt-4 flex items-center justify-between border-t border-border pt-3"><div><p className="text-[11px] font-medium">Interface density</p><p className="mt-1 text-[10px] text-muted-foreground">Adjust spacing across the workspace.</p></div><select value={density} onChange={(event) => setDensity(event.target.value)} className="scribe-select h-9 text-[10px]" aria-label="Interface density"><option>Comfortable</option><option>Compact</option></select></div></section>

    <section id="accessibility" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Eye className="size-4 text-[#6777d8]"/><h3 className="text-sm font-semibold">Accessibility</h3></div><p className="mt-1 text-[10px] text-muted-foreground">Presentation preferences for your local workspace.</p><div className="mt-3"><PreferenceSwitch label="High contrast" description="Strengthen contrast between text and surfaces." checked={highContrast} onChange={setHighContrast}/><PreferenceSwitch label="Reduced motion" description="Minimise transitions and animated interface effects." checked={reducedMotion} onChange={setReducedMotion}/><PreferenceSwitch label="Larger text" description="Increase the size of interface text." checked={largerText} onChange={setLargerText}/><PreferenceSwitch label="Spoken feedback" description="Remember that spoken feedback is preferred. Speech output is not connected." checked={spokenFeedback} onChange={setSpokenFeedback}/></div>{spokenFeedback && <div className="mt-3 flex items-center justify-between rounded-lg bg-muted/40 p-3"><label htmlFor="speech-rate" className="inline-flex items-center gap-2 text-[10px] font-medium"><Volume2 className="size-3.5"/>Speech rate</label><select id="speech-rate" value={speechRate} onChange={(event) => setSpeechRate(event.target.value)} className="scribe-select h-8 text-[10px]"><option value="0.75">0.75× · slower</option><option value="1">1× · standard</option><option value="1.25">1.25× · faster</option><option value="1.5">1.5× · fastest</option></select></div>}<div className="mt-3 flex items-center gap-2 rounded-lg border border-border p-3 text-[10px] text-muted-foreground"><Type className="size-3.5"/>Keyboard navigation and screen-reader labels are always enabled in this demo.</div></section>

    <section id="language" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Languages className="size-4 text-[#6777d8]"/><h3 className="text-sm font-semibold">Language</h3></div><p className="mt-1 text-[10px] text-muted-foreground">Language controls are local preferences; translation is not connected.</p><div className="mt-4 grid gap-3 sm:grid-cols-3">{[["Preferred input language", inputLanguage, setInputLanguage], ["Preferred output language", outputLanguage, setOutputLanguage], ["Interface language", interfaceLanguage, setInterfaceLanguage]].map(([label, value, setter]) => <div key={label as string}><label className="mb-1.5 block text-[9px] font-semibold uppercase tracking-[.1em] text-muted-foreground">{label as string}</label><select value={value as string} onChange={(event) => (setter as (value: string) => void)(event.target.value)} className="scribe-select h-9 w-full text-[10px]"><option>English</option><option>Tamil</option><option>Hindi</option><option>Telugu</option><option>Malayalam</option><option>Kannada</option></select></div>)}</div><div className="mt-4 flex items-center gap-2 rounded-lg bg-[#f3f4fa] p-3 text-[10px] text-muted-foreground dark:bg-[#292c40]"><Check className="size-3.5 text-[#6675d5]"/>Technical notation is preserved in all sample language previews.</div></section>

    <section id="privacy" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><LockKeyhole className="size-4 text-[#6777d8]"/><h3 className="text-sm font-semibold">Privacy & continuity</h3></div><p className="mt-1 text-[10px] text-muted-foreground">Control demonstration-only behaviours. No account or cloud storage is connected.</p><div className="mt-3"><PreferenceSwitch label="Semantic Lock by default" description="Keep original intent visible beside academic transformations." checked={semanticLock} onChange={setSemanticLock}/><PreferenceSwitch label="Knowledge graph visibility" description="Show the concept continuity graph in your workspace." checked={graphVisible} onChange={setGraphVisible}/></div><div className="mt-3 rounded-lg border border-border bg-muted/25 p-3"><p className="text-[10px] font-medium">Local demonstration data</p><p className="mt-1 text-[9px] leading-4 text-muted-foreground">Sample content is held in frontend state. Theme preference is stored in browser storage; documents and answers are not uploaded.</p><Button variant="outline" size="sm" onClick={() => setConfirmReset(true)} className="mt-3 h-8 rounded-lg text-[10px]"><RotateCcw className="size-3.5"/>Clear local demo data</Button></div></section>

    <section id="account" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Settings2 className="size-4 text-[#6777d8]"/><h3 className="text-sm font-semibold">Profile</h3></div><p className="mt-1 text-[10px] text-muted-foreground">A frontend profile only. Authentication is not implemented.</p><div className="mt-4 flex items-center gap-3 rounded-xl bg-muted/35 p-3"><span className="grid size-10 place-items-center rounded-full bg-[#e7e9f7] text-xs font-semibold text-[#4e5fc9] dark:bg-[#31364f] dark:text-[#c4caff]">AM</span><span className="flex-1"><span className="block text-xs font-medium">Avery Morgan</span><span className="mt-1 block text-[10px] text-muted-foreground">Personal workspace · sample profile</span></span><button onClick={() => setNotice("Profile editing is not connected in this demo.")} className="rounded-lg border border-border px-2.5 py-2 text-[9px] text-muted-foreground hover:bg-muted">Edit profile</button></div></section>
    </div></div>
    {confirmReset && <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="reset-title" className="w-full max-w-[390px] rounded-2xl border border-border bg-card p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 id="reset-title" className="text-sm font-semibold">Reset local demonstration data?</h2><p className="mt-1.5 text-xs leading-5 text-muted-foreground">This resets local preferences and the sample theme. It does not affect any account or remote data.</p></div><button onClick={() => setConfirmReset(false)} aria-label="Cancel reset" className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="size-4"/></button></div><div className="mt-5 flex gap-2"><Button onClick={() => setConfirmReset(false)} variant="outline" className="h-9 flex-1 rounded-lg">Cancel</Button><Button onClick={reset} className="h-9 flex-1 rounded-lg bg-[#4458d6] text-white">Reset demo</Button></div></section></div>}
    {notice && <div role="status" className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full border border-border bg-card px-4 py-2.5 text-[11px] shadow-lg lg:bottom-5">{notice}</div>}
  </div>
}
