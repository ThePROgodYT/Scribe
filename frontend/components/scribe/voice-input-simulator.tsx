"use client"

import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { AudioLines, Check, CircleStop, Mic2, Pause, Play, RotateCcw, X } from "lucide-react"
import { voiceService } from "@/lib/mock-services"

export function VoiceInputSimulator({ open, onClose, onInsert }: { open: boolean; onClose: () => void; onInsert: (text: string) => void }) {
  const [listening, setListening] = useState(false)
  const [paused, setPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [transcript, setTranscript] = useState("")

  useEffect(() => {
    if (!listening || paused) return
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [listening, paused])

  const start = async () => {
    setListening(true)
    setPaused(false)
    setTranscript("")
    setSeconds(0)
    const sample = await voiceService.transcribeDemo()
    setTranscript(sample)
  }
  const stop = () => setListening(false)
  const cancel = () => { setListening(false); setPaused(false); setTranscript(""); setSeconds(0); onClose() }
  const insert = () => { if (transcript) onInsert(transcript); setListening(false); setPaused(false); onClose() }
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`

  return <AnimatePresence>{open && <div className="fixed inset-0 z-[60] grid place-items-center bg-black/35 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel() }}><motion.section initial={{ opacity: 0, y: 12, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: .18 }} role="dialog" aria-modal="true" aria-labelledby="voice-title" className="w-full max-w-[470px] rounded-[20px] border border-border bg-card p-5 shadow-2xl sm:p-7"><div className="flex items-start justify-between"><div><div className="grid size-10 place-items-center rounded-xl bg-[#f0efff] text-[#596bd6] dark:bg-[#30334d]"><AudioLines className="size-[19px]" /></div><h2 id="voice-title" className="mt-4 text-lg font-semibold tracking-[-.02em]">Speak your explanation</h2><p className="mt-1 text-xs text-muted-foreground">A voice-input simulation. No microphone is accessed.</p></div><button onClick={cancel} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Close voice input"><X className="size-4" /></button></div>
    <div className="mt-6 rounded-2xl border border-border bg-muted/35 px-4 py-5"><div className="flex items-center justify-between"><span className="inline-flex items-center gap-2 text-xs font-medium">{listening && !paused ? <><i className="size-2 animate-pulse rounded-full bg-[#dc7575]"/>Listening simulation</> : paused ? "Paused" : transcript ? "Preview transcription" : "Ready when you are"}</span><span className="font-mono text-xs text-muted-foreground">{clock}</span></div><div className="my-7 flex h-10 items-center justify-center gap-1.5" aria-hidden="true">{Array.from({ length: 31 }, (_, index) => <motion.span key={index} animate={listening && !paused ? { height: [5 + (index % 4) * 2, 9 + ((index * 7) % 25), 8 + (index % 5) * 3] } : { height: 5 + (index % 4) * 2 }} transition={{ duration: .6 + (index % 4) * .12, repeat: listening && !paused ? Infinity : 0, ease: "easeInOut" }} className={`w-[3px] rounded-full ${listening && !paused ? "bg-[#6678df]" : "bg-[#c5c8d0] dark:bg-[#555956]"}`} />)}</div><p aria-live="polite" className="min-h-[48px] text-center text-[13px] leading-6 text-foreground/80">{transcript || <span className="text-muted-foreground">Your sample transcription will appear here.</span>}</p></div>
    <p className="mt-3 text-[10px] leading-4 text-muted-foreground">Demonstration only · no speech recognition service is connected</p>
    <div className="mt-5 flex items-center justify-center gap-2">{!listening && !transcript && <button onClick={() => void start()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#4458d6] px-4 text-xs font-semibold text-white hover:bg-[#384bbf]"><Mic2 className="size-4"/>Start simulation</button>}{listening && <><button onClick={() => setPaused(!paused)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-medium hover:bg-muted">{paused ? <Play className="size-4"/> : <Pause className="size-4"/>}{paused ? "Resume" : "Pause"}</button><button onClick={stop} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#34363b] px-4 text-xs font-medium text-white hover:bg-[#202226]"><CircleStop className="size-4"/>Stop</button></>}{!listening && transcript && <><button onClick={() => void start()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-medium hover:bg-muted"><RotateCcw className="size-3.5"/>Try again</button><button onClick={insert} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#4458d6] px-4 text-xs font-semibold text-white hover:bg-[#384bbf]"><Check className="size-4"/>Insert transcription</button></>}</div>
  </motion.section></div>}</AnimatePresence>
}
