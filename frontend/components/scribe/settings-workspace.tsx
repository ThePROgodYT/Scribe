"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { Check, Database, Eye, Languages, LockKeyhole, LogOut, RotateCcw, Settings2, Sun, Type, Volume2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MiniLabel } from "@/components/scribe/primitives"
import { YourData } from "@/components/scribe/your-data"
import { useAccount } from "@/components/scribe/account-provider"
import { useSession } from "@/components/scribe/session-provider"
import type { Language, PreferenceChanges, Preferences, SpeechRate } from "@/lib/api/client"
import { DEFAULT_PREFERENCES, LANGUAGE_NAMES, NOT_YET_IN_EFFECT, PREFERENCE_KEYS, type PreferenceKey } from "@/lib/preferences"
import { draftKey } from "@/lib/draft-store"
import { useDraftSave, type SavePhase } from "@/lib/use-draft-save"
import type { Me } from "@/lib/api/client"

const LABELS: Record<PreferenceKey, string> = {
  appearance: "Colour theme", density: "Interface density", high_contrast: "High contrast", reduced_motion: "Reduced motion",
  larger_text: "Larger text", spoken_feedback: "Spoken feedback", speech_rate: "Speech rate", input_language: "Preferred input language",
  output_language: "Preferred output language", interface_language: "Interface language", semantic_lock: "Semantic Lock by default",
  knowledge_graph_visible: "Knowledge graph visibility",
}

function show(key: PreferenceKey, v: unknown): string {
  if (typeof v === "boolean") return v ? "On" : "Off"
  if (key === "speech_rate") return `${v}×`
  if (key.endsWith("_language")) return LANGUAGE_NAMES[v as Language] ?? String(v)
  if (key === "appearance" || key === "density") return String(v).charAt(0).toUpperCase() + String(v).slice(1)
  return String(v)
}

function NotInEffect() {
  return <span className="ml-2 inline-block rounded-full border border-border px-1.5 py-0.5 align-middle text-xs font-normal text-muted-foreground">Saved, not yet in effect</span>
}

function PreferenceSwitch({ label, description, checked, onChange, pending }: { label: string; description: string; checked: boolean; onChange: (value: boolean) => void; pending?: boolean }) {
  const id = useId()
  return <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0"><div><p id={`${id}-label`} className="text-xs font-medium">{label}{pending && <NotInEffect />}</p><p id={`${id}-desc`} className="mt-1 text-xs leading-4 text-muted-foreground">{description}</p></div><button type="button" role="switch" aria-checked={checked} aria-labelledby={`${id}-label`} aria-describedby={`${id}-desc`} onClick={() => onChange(!checked)} className="grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"><span aria-hidden="true" className={`relative block h-[21px] w-[38px] rounded-full transition-colors ${checked ? "bg-[#4458d6]" : "bg-[#767a84] dark:bg-[#8a8d87]"}`}><span className={`absolute top-[3px] size-[15px] rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[20px]" : "translate-x-[3px]"}`}/></span></button></div>
}

const SAVE_TONE: Record<SavePhase, string> = { idle: "", saving: "text-muted-foreground", saved: "text-[#3a7858]", error: "text-destructive", offline: "text-destructive", conflict: "text-[#896540]" }

function ProfileSection() {
  const { api, signOut, session } = useSession()
  const { me, setMe } = useAccount()
  const id = useId()
  const patch = useCallback((base: number, changes: { display_name?: string | null }, signal?: AbortSignal) => api.patchMe(base, { display_name: String(changes.display_name ?? "") }, signal), [api])
  const reload = useCallback((signal?: AbortSignal) => api.getMe(signal), [api])
  const draft = useDraftSave<Me, "display_name">({ server: me!, patch, reload, onServer: setMe, persistKey: draftKey(me!.id, "me") })
  const [tooShort, setTooShort] = useState(false)
  const name = draft.value("display_name") ?? ""
  const serverFieldError = draft.problem?.fields?.find((f) => f.field === "display_name")?.message
  const error = tooShort ? "Enter a name of 1 to 100 characters." : serverFieldError ? `The name was not accepted: ${serverFieldError}` : null
  const initials = ((me?.display_name || me?.email || session?.email || "?").trim().slice(0, 2) || "?").toUpperCase()

  const save = () => {
    const trimmed = name.trim()
    if (trimmed.length < 1 || trimmed.length > 100) { setTooShort(true); return }
    setTooShort(false)
    void draft.save()
  }

  return <section id="account" className="scribe-panel p-4 sm:p-5" aria-labelledby={`${id}-title`}><div className="flex items-center gap-2"><Settings2 className="size-4 text-[#5865b8]"/><h3 id={`${id}-title`} className="text-sm font-semibold">Profile</h3></div><p className="mt-1 text-xs text-muted-foreground">Your account on this SCRIBE server.</p>
    <div className="mt-4 flex items-center gap-3 rounded-xl bg-muted/35 p-3"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-[#e7e9f7] text-xs font-semibold text-[#4e5fc9] dark:bg-[#31364f] dark:text-[#c4caff]">{initials}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{me?.display_name || "No name set"}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{me?.email ?? session?.email ?? "No email on this account"}</span></span></div>
    <div className="mt-4 max-w-[360px]"><label htmlFor={`${id}-name`} className="mb-1.5 block text-xs font-medium">Display name</label><input id={`${id}-name`} value={name} onChange={(e) => { setTooShort(false); draft.set("display_name", e.target.value) }} maxLength={100} autoComplete="name" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-name-error` : undefined} className="min-h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm aria-[invalid=true]:border-destructive"/>{error && <p id={`${id}-name-error`} className="mt-1.5 text-xs text-destructive">{error}</p>}</div>
    <div className="mt-3 flex flex-wrap items-center gap-2"><Button type="button" size="sm" onClick={save} disabled={!draft.dirty || draft.phase === "saving"} className="min-h-11 rounded-lg bg-[#4458d6] text-xs text-white">Save name</Button><p aria-live="polite" role="status" className={`text-xs ${SAVE_TONE[draft.phase]}`}>{draft.message}</p></div>
    {draft.conflict && <div className="mt-3 rounded-lg border border-[#e6c9a0] bg-[#fbf3eb] p-3 text-xs leading-5 text-[#6f5030] dark:border-[#5a4a35] dark:bg-[#3e3328] dark:text-[#e0bd91]"><p>The name was changed somewhere else. It is now &ldquo;{draft.conflict.current.display_name ?? "not set"}&rdquo;. You had typed &ldquo;{String(draft.conflict.mine.display_name ?? "")}&rdquo;.</p><div className="mt-2 flex gap-2"><Button type="button" size="sm" variant="outline" onClick={draft.reapply} className="min-h-11 rounded-lg text-xs">Use my name again</Button><Button type="button" size="sm" variant="ghost" onClick={draft.discard} className="min-h-11 rounded-lg text-xs">Keep the current name</Button></div></div>}
    <div className="mt-5 border-t border-border pt-4"><Button type="button" variant="outline" size="sm" onClick={() => void signOut()} className="min-h-11 rounded-lg text-xs"><LogOut className="size-3.5"/>Sign out</Button></div>
  </section>
}

export function SettingsWorkspace() {
  const { api } = useSession()
  const account = useAccount()
  const [confirmReset, setConfirmReset] = useState(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const prefs = account.preferences

  const patch = useCallback((base: number, changes: PreferenceChanges, signal?: AbortSignal) => api.patchPreferences(base, changes, signal), [api])
  const reload = useCallback((signal?: AbortSignal) => api.getPreferences(signal), [api])
  const draft = useDraftSave<Preferences, PreferenceKey>({ server: prefs ?? ({ ...DEFAULT_PREFERENCES, version: 1, updated_at: "" } as Preferences), patch, reload, onServer: account.setPreferences, persistKey: account.me ? draftKey(account.me.id, "preferences") : undefined })
  const v = draft.value

  useEffect(() => { if (confirmReset) cancelRef.current?.focus() }, [confirmReset])

  const restoreDefaults = () => {
    for (const key of PREFERENCE_KEYS) draft.set(key, DEFAULT_PREFERENCES[key] as never)
    setConfirmReset(false)
  }

  const header = <div className="mb-6"><MiniLabel>Make SCRIBE work for you</MiniLabel><h2 className="mt-2 text-[26px] font-semibold tracking-[-.04em]">Settings</h2><p className="mt-1.5 text-sm text-muted-foreground">Your preferences are saved to your account. Where a setting does not do anything yet, it says so.</p></div>

  if (!prefs) {
    return <div className="mx-auto max-w-[1050px]">{header}
      <div className="scribe-panel p-5" role="status" aria-live="polite">{account.status === "error" ? <><p className="text-sm font-medium">Your settings could not be loaded.</p><p className="mt-1.5 text-xs text-muted-foreground">{account.error?.message}</p><Button type="button" onClick={account.reload} variant="outline" size="sm" className="mt-3 min-h-11 rounded-lg text-xs">Try again</Button></> : <p className="text-sm text-muted-foreground">Loading your settings…</p>}</div>
    </div>
  }

  return <div className="mx-auto max-w-[1050px]">{header}
    <div className="scribe-panel sticky top-[76px] z-10 mb-4 flex flex-wrap items-center gap-3 p-3"><div className="flex gap-2"><Button type="button" size="sm" onClick={() => void draft.save()} disabled={!draft.dirty || draft.phase === "saving"} className="min-h-11 rounded-lg bg-[#4458d6] text-xs text-white">{draft.phase === "saving" ? "Saving…" : "Save changes"}</Button><Button type="button" size="sm" variant="outline" onClick={draft.discard} disabled={!draft.dirty || draft.phase === "saving"} className="min-h-11 rounded-lg text-xs">Discard changes</Button></div><p role="status" aria-live="polite" aria-atomic="true" className={`min-w-0 flex-1 text-xs leading-4 ${SAVE_TONE[draft.phase]}`}>{draft.message || (draft.dirty ? "You have unsaved changes." : "")}</p></div>
    {draft.conflict && <section aria-labelledby="conflict-title" className="mb-4 rounded-[14px] border border-[#e6c9a0] bg-[#fbf3eb] p-4 text-[#5f4425] dark:border-[#5a4a35] dark:bg-[#3e3328] dark:text-[#ecd2ac]"><h3 id="conflict-title" className="text-sm font-semibold">These settings were changed somewhere else</h3><p className="mt-1 text-xs leading-5">Your changes were not saved, and nothing was overwritten. The page now shows the current settings. Here is what you had changed:</p><ul className="mt-2 list-disc pl-5 text-xs leading-5">{(Object.keys(draft.conflict.mine) as PreferenceKey[]).map((key) => <li key={key}>{LABELS[key]}: you chose <strong>{show(key, draft.conflict!.mine[key])}</strong>, it is now <strong>{show(key, draft.conflict!.current[key])}</strong>.</li>)}</ul><div className="mt-3 flex gap-2"><Button type="button" size="sm" onClick={draft.reapply} className="min-h-11 rounded-lg bg-[#4458d6] text-xs text-white">Put my changes back</Button><Button type="button" size="sm" variant="outline" onClick={draft.discard} className="min-h-11 rounded-lg text-xs">Keep the current settings</Button></div></section>}

    <div className="grid gap-4 lg:grid-cols-[210px_minmax(0,1fr)]"><nav aria-label="Settings sections" className="scribe-panel flex h-fit gap-1 overflow-x-auto p-2 lg:flex-col">{[["Appearance", "appearance", Sun], ["Accessibility", "accessibility", Eye], ["Language", "language", Languages], ["Privacy", "privacy", LockKeyhole], ["Account", "account", Settings2], ["Your data", "data", Database]].map(([label, anchor, Icon]) => { const Component = Icon as typeof Sun; return <a key={label as string} href={`#${anchor as string}`} className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg px-3 py-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"><Component className="size-4"/>{label as string}</a> })}</nav><div className="flex flex-col gap-4"><section id="appearance" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Sun className="size-4 text-[#5865b8]"/><h3 className="text-sm font-semibold">Appearance</h3></div><p className="mt-1 text-xs text-muted-foreground">Choose how SCRIBE looks. It applies when you save.</p><fieldset className="mt-4"><legend className="sr-only">Colour theme</legend><div className="grid grid-cols-3 gap-2">{([["light", "Light", "bg-[#fafaf8]"], ["dark", "Dark", "bg-[#202321]"], ["system", "System", "bg-gradient-to-r from-[#fafaf8] to-[#202321]"]] as const).map(([value, label, swatch]) => <button type="button" key={value} aria-pressed={v("appearance") === value} onClick={() => draft.set("appearance", value)} className={`rounded-xl border p-2 text-left ${v("appearance") === value ? "border-[#9ea8e8] bg-[#f8f8ff] dark:bg-[#282b41]" : "border-border hover:bg-muted/40"}`}><span className={`mb-2 block h-12 rounded-lg border border-border ${swatch}`}/><span className="text-xs font-medium">{label}</span></button>)}</div></fieldset><div className="mt-4 flex items-center justify-between border-t border-border pt-3"><div><label htmlFor="density" className="text-xs font-medium">Interface density</label><p className="mt-1 text-xs text-muted-foreground">Adjust spacing across the workspace.</p></div><select id="density" value={v("density")} onChange={(event) => draft.set("density", event.target.value as Preferences["density"])} className="scribe-select min-h-11 text-xs"><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></div></section>

    <section id="accessibility" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Eye className="size-4 text-[#5865b8]"/><h3 className="text-sm font-semibold">Accessibility</h3></div><p className="mt-1 text-xs text-muted-foreground">High contrast, reduced motion and larger text apply across the app when you save.</p><div className="mt-3"><PreferenceSwitch label="High contrast" description="Strengthen contrast between text and surfaces." checked={v("high_contrast")} onChange={(x) => draft.set("high_contrast", x)}/><PreferenceSwitch label="Reduced motion" description="Minimise transitions and animated interface effects." checked={v("reduced_motion")} onChange={(x) => draft.set("reduced_motion", x)}/><PreferenceSwitch label="Larger text" description="Increase the size of interface text." checked={v("larger_text")} onChange={(x) => draft.set("larger_text", x)}/><PreferenceSwitch label="Spoken feedback" description="Remember that spoken feedback is preferred. SCRIBE does not speak messages by itself yet: objects are read aloud only when you press a Read button on a document." checked={v("spoken_feedback")} onChange={(x) => draft.set("spoken_feedback", x)} pending={NOT_YET_IN_EFFECT.has("spoken_feedback")}/></div><div className="mt-3 flex items-center justify-between rounded-lg bg-muted/40 p-3"><label htmlFor="speech-rate" className="inline-flex items-center gap-2 text-xs font-medium"><Volume2 className="size-3.5"/>Speech rate for reading objects aloud</label><select id="speech-rate" value={String(v("speech_rate"))} onChange={(event) => draft.set("speech_rate", Number(event.target.value) as SpeechRate)} className="scribe-select min-h-11 text-xs"><option value="0.75">0.75× · slower</option><option value="1">1× · standard</option><option value="1.25">1.25× · faster</option><option value="1.5">1.5× · fastest</option></select></div> <div className="mt-3 flex items-center gap-2 rounded-lg border border-border p-3 text-xs text-muted-foreground"><Type className="size-3.5"/>Keyboard navigation and screen-reader labels are always on.</div></section>

    <section id="language" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><Languages className="size-4 text-[#5865b8]"/><h3 className="text-sm font-semibold">Language</h3></div><p className="mt-1 text-xs text-muted-foreground">SCRIBE reads English everywhere, and also reads Tamil in mathematics and physics documents. Words in other languages are kept exactly as given and are not read. Nothing is translated. The three choices below are saved, but nothing uses them yet: you choose the language of each document on its page.</p><div className="mt-4 grid gap-3 sm:grid-cols-3">{(["input_language", "output_language", "interface_language"] as const).map((key) => <div key={key}><label htmlFor={key} className="mb-1.5 block text-xs font-semibold uppercase tracking-[.1em] text-muted-foreground">{LABELS[key]}</label><select id={key} value={v(key)} onChange={(event) => draft.set(key, event.target.value as Language)} className="scribe-select min-h-11 w-full text-xs">{(Object.keys(LANGUAGE_NAMES) as Language[]).map((code) => <option key={code} value={code}>{LANGUAGE_NAMES[code]}</option>)}</select><span className="mt-1 block text-xs text-muted-foreground">Saved, not yet in effect</span></div>)}</div></section>

    <section id="privacy" className="scribe-panel p-4 sm:p-5"><div className="flex items-center gap-2"><LockKeyhole className="size-4 text-[#5865b8]"/><h3 className="text-sm font-semibold">Privacy & continuity</h3></div><p className="mt-1 text-xs text-muted-foreground">The Semantic Lock default is in effect for new documents. The knowledge graph has its own page, where it is off until you say yes to its notice. The switch below is only about showing it in your workspace: it is not consent, and it does not turn the graph on or off.</p><div className="mt-3"><PreferenceSwitch label="Semantic Lock by default" description="The Semantic Lock a new document starts with (a copy keeps its own). On: every wording change waits for your decision. You can turn it on or off for each document on its page." checked={v("semantic_lock")} onChange={(x) => draft.set("semantic_lock", x)}/><PreferenceSwitch label="Knowledge graph visibility" description="Show the knowledge graph in your workspace. This is not consent: the graph stays off until you say yes on its own page." checked={v("knowledge_graph_visible")} onChange={(x) => draft.set("knowledge_graph_visible", x)} pending/></div><div className="mt-3 rounded-lg border border-border bg-muted/25 p-3"><p className="text-xs font-medium">Defaults</p><p className="mt-1 text-xs leading-4 text-muted-foreground">Puts the default value of every setting on this page. Nothing changes until you save.</p><Button type="button" variant="outline" size="sm" onClick={() => setConfirmReset(true)} className="mt-3 min-h-11 rounded-lg text-xs"><RotateCcw className="size-3.5"/>Restore defaults</Button></div></section>

    <ProfileSection />
    <YourData />
    </div></div>
    {confirmReset && <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4" onKeyDown={(e) => { if (e.key === "Escape") setConfirmReset(false) }}><section role="alertdialog" aria-modal="true" aria-labelledby="reset-title" aria-describedby="reset-desc" className="w-full max-w-[390px] rounded-2xl border border-border bg-card p-5 shadow-2xl"><div className="flex items-start justify-between"><div><h2 id="reset-title" className="text-sm font-semibold">Restore the default settings?</h2><p id="reset-desc" className="mt-1.5 text-xs leading-5 text-muted-foreground">This puts the default value of every setting on the page. Nothing is saved until you choose Save changes, and you can discard it.</p></div><button type="button" onClick={() => setConfirmReset(false)} aria-label="Cancel" className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="size-4"/></button></div><div className="mt-5 flex gap-2"><Button ref={cancelRef} type="button" onClick={() => setConfirmReset(false)} variant="outline" className="min-h-11 flex-1 rounded-lg">Cancel</Button><Button type="button" onClick={restoreDefaults} className="min-h-11 flex-1 rounded-lg bg-[#4458d6] text-white"><Check className="size-3.5"/>Restore defaults</Button></div></section></div>}
  </div>
}
