import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Engine, Result } from '../core/engine';
import { stripPrefix } from '../core/edit';
import { Mode, AirNode } from '../core/air/types';
import { DEMOS, DemoDef } from './demos';
import { NodeView, VerdictBadge } from './NodeView';
import { say, stopSpeaking, recogniserAvailable, startRecogniser, TtsSettings } from './speech';
import { speak as speakMath } from '../core/math/print';
import { MathPayload, mathExprOf } from '../demos/maths';
import { performVoiceAction } from './musicActions';
import { downloadCode, performCodeVoiceAction } from './codeActions';
import { downloadWriting, performWritingVoiceAction } from './writingActions';
import { WritingToolbar } from './WritingViews';
import { TYPES as WTYPES } from '../demos/writingTypes';
import { skippedEdits } from '../demos/writing';
import { ExamApp, isSitting } from './exam/ExamApp';
import type { ExamSession } from '../core/exam';
import { ExportPanel } from './exports/ExportPanel';
import { exportDemo } from './exports/demoExport';
import { parseExportCommand } from './exports/formats';
import type { ReadingRequest } from '../core/reading';
import { ClaudePanel } from './ClaudePanel';
import { askClaude, serviceName } from './claudeReading';

type LogLine = { id: number; who: 'you' | 'scribe'; text: string; kind?: Result['kind'] };

const MODE_TEXT: Record<Mode, string> = {
  practice: 'Practice: checking, questions and oral defence are on.',
  scribe: 'Scribe (exam accommodation): notation only. No feedback, no tutoring.',
  assessment: 'Assessment (institution test): notation only. No feedback, no tutoring.',
};

export function App() {
  const engineRef = useRef<Engine>();
  if (!engineRef.current) {
    engineRef.current = new Engine();
    engineRef.current.readingService = serviceName();
  }
  const engine = engineRef.current;
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => engine.store.subscribe(force), [engine]);

  const [view, setView] = useState<'practice' | 'exam'>('practice');
  const [examState, setExamState] = useState<string | undefined>();
  const examHolder = useRef<ExamSession | undefined>(undefined);
  const locked = view === 'exam' && isSitting(examState);
  const [demo, setDemo] = useState<DemoDef>(DEMOS[0]);
  const [stepIdx, setStepIdx] = useState(0);
  const [text, setText] = useState('');
  const [asCommand, setAsCommand] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const [tts, setTtsState] = useState<TtsSettings>({ enabled: true, rate: 1, lang: 'en-IN' });
  // a ref so a scripted language switch applies to the read-back in the same step
  const ttsRef = useRef(tts);
  const setTts = (next: TtsSettings) => {
    ttsRef.current = next;
    setTtsState(next);
  };
  const [listening, setListening] = useState<null | (() => void)>(null);
  const [aiOnly, setAiOnly] = useState(false);
  const [tab, setTab] = useState<'review' | 'layerA' | 'ops'>('review');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const counter = useRef(0);
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; // keep the newest line in view
  }, [log]);

  useEffect(() => {
    if (demo.module) engine.setSubject(demo.module);
  }, [demo, engine]);

  const announce = useCallback((r: Pick<Result, 'say' | 'politeness' | 'lang'>) => {
    if (r.politeness === 'assertive') {
      setAssertive('');
      setTimeout(() => setAssertive(r.say), 30);
    } else {
      setPolite('');
      setTimeout(() => setPolite(r.say), 30);
    }
    say(r.say, r.lang ? { ...ttsRef.current, lang: r.lang } : ttsRef.current);
  }, []);

  const push = (who: LogLine['who'], t: string, kind?: Result['kind']) =>
    setLog((l) => [...l.slice(-40), { id: ++counter.current, who, text: t, kind }]);

  // the only caller of the Claude parse path: runs a request the engine made after the student said yes
  const asking = useRef<{ id: number; ctl: AbortController }>();
  const stopAsking = () => {
    if (asking.current && engine.readingInFlight !== asking.current.id) {
      asking.current.ctl.abort();
      asking.current = undefined;
    }
  };
  useEffect(stopAsking); // a request the engine no longer waits for is not waited for here either
  useEffect(() => () => asking.current?.ctl.abort(), []);
  const runReading = async (req: ReadingRequest) => {
    const ctl = new AbortController();
    asking.current = { id: req.id, ctl };
    const out = await askClaude(req.text, { lang: ttsRef.current.lang, signal: ctl.signal });
    if (asking.current?.ctl === ctl) asking.current = undefined;
    const r = engine.finishReading(req.id, out);
    if (!r) return; // already dropped, and said so
    push('scribe', r.say, r.kind);
    announce(r);
  };
  /** Anything Claude was asked, or has suggested, ends here. Said aloud when there was something. */
  const dropReading = () => {
    const said = engine.dropReading();
    stopAsking();
    if (!said) return;
    push('scribe', said, 'error');
    announce({ say: said, politeness: 'assertive' });
  };

  const send = useCallback(
    (input: string, opts: { asCommand?: boolean; layer?: 'L1' | 'L2'; source?: string } = {}) => {
      if (!input.trim()) return;
      push('you', input);
      // "export as Word / PDF / LaTeX / HTML / Markdown / JSON": made here, for every demo. The writing and code
      // demos keep their own HTML and Markdown files (their engine commands, below).
      const isCmd = opts.asCommand ?? asCommand;
      const fmt = isCmd || stripPrefix(input).prefixed ? parseExportCommand(input) : undefined;
      const own = (demo.id === 'writing' && (fmt === 'html' || fmt === 'markdown')) || (demo.id === 'code' && fmt === 'html');
      if (fmt && !own) {
        void exportDemo(engine.store, demo.title, fmt).then((res) => {
          push('scribe', res.message, res.ok ? 'command' : 'error');
          announce({ say: res.message, politeness: res.ok ? 'polite' : 'assertive' });
        });
        return;
      }
      const r = engine.handle(input, { asCommand: opts.asCommand ?? asCommand, layer: opts.layer ?? 'L1', source: opts.source ?? 'keyboard text' });
      push('scribe', r.say, r.kind);
      announce(r);
      if (r.askClaude) {
        // the practice view is not on the page during a sitting; if it ever were, still nothing is sent
        if (isSitting(examHolder.current?.state)) dropReading();
        else void runReading(r.askClaude);
      }
      // the browser-only half of a music voice command: sound and file saving
      if ((demo.id === 'music' || demo.id === 'code' || demo.id === 'writing') && r.ok && r.kind === 'command') {
        const bare = stripPrefix(input).body;
        const problem = demo.id === 'code' ? performCodeVoiceAction(engine.store, bare) : demo.id === 'writing' ? performWritingVoiceAction(engine.store, bare) : performVoiceAction(engine.store, bare);
        if (problem) {
          push('scribe', problem, 'error');
          announce({ say: problem, politeness: 'polite' });
        }
      }
    },
    [engine, asCommand, announce, demo.id],
  );

  const changeMode = (m: Mode) => {
    const r = engine.setMode(m);
    push('scribe', r.say, 'command');
    announce(r);
    const sk = demo.id === 'writing' ? skippedEdits.get(engine.store) ?? [] : [];
    if (sk.length) {
      const msg = `${sk.length} voice edit${sk.length === 1 ? ' was' : 's were'} not replayed on your own words, because replaying ${sk.length === 1 ? 'it' : 'them'} would have changed a different sentence. Say “what was skipped” to hear which.`;
      push('scribe', msg, 'error');
      announce({ say: msg, politeness: 'assertive' });
    }
  };

  const resetDoc = () => {
    dropReading();
    engine.store.reset();
    engine.dropPending();
  };

  const playNext = () => {
    const step = demo.steps[stepIdx];
    if (!step) return;
    if (step.reset) resetDoc();
    if (step.ttsLang && step.ttsLang !== ttsRef.current.lang) setTts({ ...ttsRef.current, lang: step.ttsLang });
    if (step.mode && step.mode !== engine.mode) changeMode(step.mode);
    if (step.input) send(step.input, { asCommand: step.command ?? false, source: 'demo script' });
    setStepIdx((i) => i + 1);
  };

  const restartScript = () => {
    resetDoc();
    if (engine.mode !== 'practice') changeMode('practice');
    setStepIdx(0);
    setLog([]);
  };

  // keyboard shortcuts: Alt+Enter = play next step, Ctrl+M = toggle Dictate/Command
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'practice') return; // in the exam area nothing here is reachable by shortcut
      if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        playNext();
      }
      if (e.ctrlKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        setAsCommand((c) => !c);
      }
      if (e.key === 'Escape') stopSpeaking();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    send(text);
    setText('');
    inputRef.current?.focus();
  };

  const toggleMic = () => {
    if (listening) {
      listening();
      setListening(null);
      return;
    }
    const stop = startRecogniser(
      tts.lang,
      (t) => send(t, { layer: 'L2', source: 'in-app speech (Web Speech API)' }),
      () => setListening(null),
      (msg) => announce({ say: msg, politeness: 'assertive' }),
    );
    setListening(() => stop);
  };

  const nodes = engine.store.all();
  const shown = aiOnly ? nodes.filter((n) => n.aiTouched || ['T2', 'T3', 'T4'].includes(n.source.transform)) : nodes;
  // writing: the answer first, then the cut plan, then the held changes
  const writingRank = (n: AirNode) => (n.type === WTYPES.cutplan ? 1 : n.type === WTYPES.proposal ? 2 : 0);
  const mainNodes = shown.filter((n) => n.parent === null).sort((x, y) => (demo.id === 'writing' ? writingRank(x) - writingRank(y) : 0));
  const claimNodes = shown.filter((n) => n.parent !== null); // semantic layer (claim set)
  const allChecks = nodes.flatMap((n) => n.validation.checks);
  const review = engine.reviewQueue();
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const n of nodes) c[n.validation.status] = (c[n.validation.status] ?? 0) + 1;
    return c;
  }, [nodes]);

  const nodeSpeech = (n: AirNode) => {
    const ex = mathExprOf(n);
    return ex ? speakMath(ex) : n.spoken_names[0];
  };

  const restore = (n: AirNode) => {
    try {
      const label = `restore original of ${n.spoken_names[0]}`;
      const ch = engine.store.apply(
        [
          { kind: 'replace_subtree', target: n.id, after: n.original, transform: 'T0', actor: 'student', label },
          // the original came from the dictation alone, so its sources go back with it
          { kind: 'set_attr', target: n.id, attr: 'source', after: { ...n.source, utterances: n.source.utterances.slice(0, 1) }, transform: 'T0', actor: 'student', label: 'restore original sources' },
        ],
        'restore original',
      );
      const r = { say: `Restored the original. ${engine.readChange(ch)}`, politeness: 'polite' as const };
      push('scribe', r.say, 'command');
      announce(r);
    } catch (e) {
      const r = engine.fail(e);
      push('scribe', r.say, 'error');
      announce(r);
    }
  };

  const step = demo.steps[stepIdx];

  if (view === 'exam') {
    return (
      <div className="app app-exam">
        <a className="skip" href="#main">Skip to the exam</a>
        <div aria-live="polite" className="sr-only" role="status">{polite}</div>
        <div aria-live="assertive" className="sr-only" role="alert">{assertive}</div>
        <nav className="rail" aria-label="Exam">
          <div className="brand">
            <span className="logo" aria-hidden="true">S</span>
            <div>
              <div className="brand-name">SCRIBE 3.0</div>
              <div className="brand-sub">exam area</div>
            </div>
          </div>
          {locked && <p className="exam-banner" role="note"><span aria-hidden="true">●</span> A sitting is in progress. The practice demos, the mode switch, the script runner, example dictations and every kind of checking are not available until it is handed in.</p>}
          <fieldset className="tts">
            <legend className="rail-h">Read-back</legend>
            <label className="row">
              <input type="checkbox" checked={tts.enabled} onChange={(e) => setTts({ ...tts, enabled: e.target.checked })} /> Speak aloud
            </label>
            <label className="row">
              Rate <input type="range" min={0.5} max={2} step={0.1} value={tts.rate} onChange={(e) => setTts({ ...tts, rate: +e.target.value })} aria-valuetext={`${tts.rate} times`} />
              <span>{tts.rate.toFixed(1)}×</span>
            </label>
            <label className="row">
              Language
              <select value={tts.lang} onChange={(e) => setTts({ ...tts, lang: e.target.value })}>
                <option value="en-IN">English (India)</option>
                <option value="ta-IN">Tamil</option>
                <option value="hi-IN">Hindi</option>
              </select>
            </label>
          </fieldset>
          <p className="fine">Real here: the session clock, the locks, the hash-chained logs, the bundle verifier, offline exports. Optional: a signed sitting on the SCRIBE server, with signed tokens and a signed record. Stubbed: examiner login (whoever holds the secret is the examiner), a saved copy of the session (closing this page loses it).</p>
        </nav>
        <ExamApp
          holder={examHolder}
          announce={announce}
          lang={tts.lang}
          onState={setExamState}
          onClose={() => {
            stopSpeaking();
            setView('practice');
          }}
        />
      </div>
    );
  }

  const renderNode = (n: AirNode, i: number) => {
    const maths = n.type.startsWith('math.') || n.type === 'text.raw';
    return (
      <NodeView
        key={n.id}
        node={n}
        index={i}
        selected={engine.store.lastTouched === n.id}
        speech={nodeSpeech(n)}
        description={maths ? undefined : engine.describe(n, 'brief', false)}
        allChecks={allChecks}
        withheld={!!engine.store.withheld(n.id)}
        onSelect={() => (engine.store.lastTouched = n.id)}
        onAnnounce={(m) => announce({ say: m, politeness: 'polite' })}
        nodes={nodes}
        onCommand={(c) => send(c, { asCommand: true })}
        aiOnly={aiOnly}
        onExport={(f) => {
          const ok = downloadCode(engine.store, f);
          const m = ok ? (f === 'python' ? 'Python file saved.' : 'HTML print page saved.') : 'This browser cannot save files from here.';
          push('scribe', m, ok ? 'command' : 'error');
          announce({ say: m, politeness: 'polite' });
        }}
        onRead={() => {
          const r = { say: engine.describe(n), politeness: 'polite' as const };
          announce(r);
        }}
        onAnswer={(c) => send(c)}
        reading={demo.id === 'maths' && n.type === 'text.raw' ? <ClaudePanel engine={engine} node={n} onSay={(t, asCommand) => send(t, { asCommand })} /> : undefined}
        // derived projections must never be "restored" out of step with their claims
        canRestore={maths && JSON.stringify(n.payload) !== JSON.stringify(n.original) && (n.payload as MathPayload).kind !== 'equation'}
        onRestore={() => restore(n)}
      />
    );
  };

  return (
    <div className="app">
      <a className="skip" href="#dictation">Skip to dictation</a>
      <div aria-live="polite" className="sr-only" role="status">{polite}</div>
      <div aria-live="assertive" className="sr-only" role="alert">{assertive}</div>

      {/* ---------------------------------------------------------- left rail */}
      <nav className="rail" aria-label="Demos and mode">
        <div className="brand">
          <span className="logo" aria-hidden="true">S</span>
          <div>
            <div className="brand-name">SCRIBE 3.0</div>
            <div className="brand-sub">academic knowledge compiler · prototype</div>
          </div>
        </div>

        <h2 className="rail-h">Demos</h2>
        <ul className="demo-list">
          {DEMOS.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className={`demo-btn${d.id === demo.id ? ' active' : ''}`}
                aria-current={d.id === demo.id ? 'true' : undefined}
                disabled={!d.ready}
                onClick={() => {
                  setDemo(d);
                  resetDoc();
                  setStepIdx(0);
                }}
              >
                <span className="demo-title">{d.title}</span>
                <span className="demo-blurb">{d.blurb}</span>
                {!d.ready && <span className="tag tag-planned">Not built yet</span>}
              </button>
            </li>
          ))}
        </ul>

        <h2 className="rail-h">Exam</h2>
        <button type="button" className="demo-btn exam-entry" onClick={() => {
            engine.dropPending();
            dropReading();
            setView('exam');
          }}>
          <span className="demo-title">Exam: examiner console and candidate view</span>
          <span className="demo-blurb">Approve questions, run a timed sitting, sign off, download the answer script.</span>
        </button>

        <fieldset className="modes">
          <legend className="rail-h">Mode</legend>
          {(['practice', 'scribe', 'assessment'] as Mode[]).map((m) => (
            <label key={m} className={`mode-opt${engine.mode === m ? ' on' : ''}`}>
              <input type="radio" name="mode" value={m} checked={engine.mode === m} onChange={() => changeMode(m)} />
              <span className="mode-name">{m.charAt(0).toUpperCase() + m.slice(1)}</span>
            </label>
          ))}
          <p className="mode-desc">{MODE_TEXT[engine.mode]}</p>
        </fieldset>

        <fieldset className="tts">
          <legend className="rail-h">Read-back</legend>
          <label className="row">
            <input type="checkbox" checked={tts.enabled} onChange={(e) => setTts({ ...tts, enabled: e.target.checked })} /> Speak aloud
          </label>
          <label className="row">
            Rate <input type="range" min={0.5} max={2} step={0.1} value={tts.rate} onChange={(e) => setTts({ ...tts, rate: +e.target.value })} aria-valuetext={`${tts.rate} times`} />
            <span>{tts.rate.toFixed(1)}×</span>
          </label>
          <label className="row">
            Language
            <select value={tts.lang} onChange={(e) => setTts({ ...tts, lang: e.target.value })}>
              <option value="en-IN">English (India)</option>
              <option value="ta-IN">Tamil</option>
              <option value="hi-IN">Hindi</option>
            </select>
          </label>
        </fieldset>

        <div className="honesty">
          <h2 className="rail-h">What is real here</h2>
          <ul>
            <li><span className="tag tag-proven">Proven</span> KaTeX + MathML, browser TTS</li>
            <li><span className="tag tag-proposed">Proposed</span> Spoken-maths parser, CAS checks, ops ledger: built and tested in this prototype</li>
            <li><span className="tag tag-proposed">Proposed</span> Physics: rule-based claim extraction, derived FBD and v–t graph, M/L/T dimension checker, ΣF = ma check: built and tested here</li>
            <li><span className="tag tag-proven">Proven</span> Music: WebAudio sine tones (labelled “plain tones, without gamakas”), the MusicXML and MIDI file formats</li>
            <li><span className="tag tag-proposed">Proposed</span> Music: rational-sum meter check (Verified), one-raga rule table (membership is Consistent only), swara grid and staff renderers, hand-written MusicXML/MIDI exporters (not yet opened in a notation app)</li>
            <li><span className="tag tag-experimental">Experimental</span> Music: Carnatic swara encoding (octave placement, ascending/descending expansion, “F sharp” → Ma2). Gamakas are not modelled</li>
            <li><span className="tag tag-proposed">Proposed</span> Code: one IR with pseudocode, Python and flowchart views; each read back from its own text into a control-flow graph and compared (Verified means the views agree, not that the algorithm is right); in-browser interpreter of a Python subset (not CPython, no Pyodide); Ochiai fault localisation (a heuristic)</li>
            <li><span className="tag tag-experimental">Experimental</span> Code: rule-based English-to-algorithm parser; tests passing is only Consistent; AI tests take their answers from a linear search
            </li>
            <li><span className="tag tag-proposed">Proposed</span> Writing: headings, paragraphs and the effects list only from words you said; the claim diff (a closed list of meaning-preserving edits; anything else is held as T3; a word-level heuristic, Consistent at most); an exact word count (the only thing Verified); Markdown and HTML export</li>
            <li><span className="tag tag-experimental">Experimental</span> Writing: self-correction (“no wait”) applied only when the replaced words can be found with certainty, otherwise kept as typed; <strong>Simulated polish (fixed rules, no AI model)</strong>, which includes one deliberately unsafe rewrite to show the lock; the cut suggestion rule. Facts are never checked</li>
            <li><span className="tag tag-experimental">Experimental</span> In-app speech for Indian languages (Web Speech API stand-in)</li>
            <li><span className="tag tag-experimental">Experimental</span> Ask Claude to read maths SCRIBE could not (practice only, only when you ask and say yes; needs the local service with an Anthropic key; never run against the real API here). What it suggests stays marked as AI and is never checked as right</li>
            <li><span className="tag tag-experimental">Experimental</span> Oral defence (rule-based feedback, practice only); Tamil glossary (needs teacher review); prose ↔ claims lift (heuristic: Consistent at most)</li>
            <li><span className="tag tag-proposed">Proposed</span> Exam flow: examiner console stub, session clock with compensatory time, locked exam sessions, hash-chained answer bundle and a verifier (hash-chained, not signed); optionally a signed sitting, mirrored to the SCRIBE server and compared with its signed record; exports to LaTeX, HTML, Markdown and AIR JSON in the browser, Word and PDF through the export service</li>
            <li><span className="tag tag-planned">Not built</span> A SymPy cross-check called from the page, examiner accounts, a QR code on the answer script</li>
          </ul>
        </div>
      </nav>

      {/* ---------------------------------------------------------- centre */}
      <main className="centre" id="main">
        <section className="runner" aria-label="Demo script">
          <div className="runner-text">
            <span className="runner-step">Step {Math.min(stepIdx + 1, demo.steps.length)} of {demo.steps.length}</span>
            <span className="runner-label">{step ? step.label : 'Script finished. Restart, or dictate your own.'}</span>
          </div>
          <div className="runner-btns">
            <button type="button" className="primary" onClick={playNext} disabled={!step} aria-keyshortcuts="Alt+Enter">
              Play next step
            </button>
            <button type="button" onClick={restartScript}>Restart</button>
          </div>
        </section>

        <form className="dictation" onSubmit={submit} id="dictation">
          <div className="toggle" role="radiogroup" aria-label="Input is">
            <button type="button" role="radio" aria-checked={!asCommand} className={!asCommand ? 'on' : ''} onClick={() => setAsCommand(false)}>
              Dictate
            </button>
            <button type="button" role="radio" aria-checked={asCommand} className={asCommand ? 'on' : ''} onClick={() => setAsCommand(true)} aria-keyshortcuts="Control+M">
              Command
            </button>
          </div>
          <label htmlFor="dict-input" className="sr-only">
            {asCommand ? 'Command' : 'Dictation'}: type, or use your keyboard’s microphone
          </label>
          <textarea
            id="dict-input"
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.altKey) submit(e as unknown as React.FormEvent);
            }}
            rows={3}
            placeholder={asCommand ? 'e.g. read step 2 · undo · take e to the x common · where am I' : 'Speak with your keyboard’s mic (Whisper Flow, Gboard…) or type. Start with "Scribe," for a command.'}
          />
          <div className="dict-btns">
            <button type="submit" className="primary">{asCommand ? 'Run command' : 'Add'}</button>
            <button type="button" onClick={toggleMic} aria-pressed={!!listening} disabled={!recogniserAvailable()} title="L2 in-app speech (Web Speech API stand-in)">
              {listening ? 'Stop mic' : 'Mic (L2)'}
            </button>
            <button type="button" onClick={() => send('where am I', { asCommand: true })}>Where am I?</button>
            <button type="button" onClick={() => send('undo', { asCommand: true })} disabled={!engine.store.canUndo()}>Undo</button>
          </div>
          {demo.examples.length > 0 && (
            <details className="examples">
              <summary>Example dictations</summary>
              <ul>
                {demo.examples.map((ex) => (
                  <li key={ex}>
                    <button type="button" className="link" onClick={() => setText(ex)}>{ex}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </form>

        <section className="document" aria-label="Document">
          <div className="doc-head">
            <h2>Document</h2>
            <div className="doc-summary" aria-label="Verdict summary">
              {(['verified', 'consistent', 'unchecked', 'conflict', 'invalid'] as const).map((v) =>
                counts[v] ? (
                  <span key={v} className="count">
                    <VerdictBadge v={v} small /> ×{counts[v]}
                  </span>
                ) : null,
              )}
            </div>
            <label className="row ai-only">
              <input type="checkbox" checked={aiOnly} onChange={(e) => setAiOnly(e.target.checked)} /> Show only AI-touched
            </label>
          </div>
          <ExportPanel
            store={engine.store}
            title={demo.title}
            onResult={(ok, m) => {
              push('scribe', m, ok ? 'command' : 'error');
              announce({ say: m, politeness: ok ? 'polite' : 'assertive' });
            }}
          />
          {shown.length === 0 && (
            <p className="empty">
              {aiOnly ? 'No AI-touched content. Every object here comes from your own words (T0/T1).' : 'Nothing yet. Press "Play next step" or dictate.'}
            </p>
          )}
          {demo.id === 'writing' && (
            <WritingToolbar
              nodes={nodes}
              mode={engine.mode}
              skipped={skippedEdits.get(engine.store) ?? []}
              onCommand={(c) => send(c, { asCommand: true })}
              onExport={(f) => {
                const ok = downloadWriting(engine.store, f);
                const m = ok ? (f === 'markdown' ? 'Markdown file saved: the answer only.' : 'HTML file saved: the answer only.') : 'There is nothing to export, or this browser cannot save files from here.';
                push('scribe', m, ok ? 'command' : 'error');
                announce({ say: m, politeness: 'polite' });
              }}
            />
          )}
          {mainNodes.map((n, i) => renderNode(n, i))}
          {claimNodes.length > 0 && (
            <details className="claimset">
              <summary>Semantic layer: the claim set ({claimNodes.length} nodes). Every projection above is linked to these.</summary>
              {claimNodes.map((n, i) => renderNode(n, mainNodes.length + i))}
            </details>
          )}
        </section>

        <section className="conversation" aria-label="Conversation log">
          <h2>Conversation</h2>
          <ol ref={logRef} tabIndex={0} aria-label="Conversation lines">
            {log.map((l) => (
              <li key={l.id} className={`msg ${l.who} kind-${l.kind ?? ''}`}>
                <span className="who">{l.who === 'you' ? 'You' : 'SCRIBE'}</span> {l.text}
              </li>
            ))}
          </ol>
        </section>
      </main>

      {/* ---------------------------------------------------------- right panel */}
      <aside className="panel" aria-label="Checks and provenance">
        <div className="tabs" role="tablist">
          {(
            [
              ['review', `Review (${review.length})`],
              ['layerA', 'Layer A: your words'],
              ['ops', 'Layer B: changes'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'review' && (
          <div role="tabpanel">
            {review.length === 0 ? (
              <p className="empty">Nothing to review.</p>
            ) : (
              <ul className="review">
                {review.map((n) => (
                  <li key={n.id}>
                    <strong>{n.spoken_names[0]}</strong> <VerdictBadge v={n.validation.status} small />
                    <div>{n.validation.checks.find((c) => c.verdict === 'conflict' || c.question)?.detail ?? n.validation.checks[0]?.detail}</div>
                    {n.validation.checks.find((c) => c.question)?.question && <div className="check-question">{n.validation.checks.find((c) => c.question)!.question}</div>}
                  </li>
                ))}
              </ul>
            )}
            <p className="fine">Conflicts name both places and ask which you meant. SCRIBE never auto-corrects content.</p>
          </div>
        )}

        {tab === 'layerA' && (
          <div role="tabpanel">
            <p className="fine">
              Append-only, SHA-256 hash-chained. Chain check: <strong>{engine.store.ledger.verify() ? 'intact' : 'BROKEN'}</strong>
            </p>
            <ol className="ledger">
              {engine.store.ledger.all().map((e) => (
                <li key={e.seq}>
                  <div className="ledger-meta">
                    #{e.seq} · {e.kind} · {e.layer} · {e.source}
                  </div>
                  <div className="ledger-text">{e.text}</div>
                  <code className="hash" title={e.hash}>{e.hash.slice(0, 16)}…</code>
                </li>
              ))}
            </ol>
          </div>
        )}

        {tab === 'ops' && (
          <div role="tabpanel">
            <p className="fine">
              Every change is a typed op with its inverse. Op-log chain: <strong>{engine.store.verifyLog() ? 'intact' : 'BROKEN'}</strong>
            </p>
            <ol className="ops">
              {[...engine.store.ops()].reverse().map((o) => (
                <li key={o.seq}>
                  <span className={`tclass t-${o.transform}`}>{o.transform}</span> <span className="op-kind">{o.kind}</span> {o.label ?? ''}
                  <span className="op-meta"> · {o.actor} · #{o.seq}</span>
                </li>
              ))}
            </ol>
            <p className="fine">T0 transcription · T1 notation · T2 polish · T3 content correction · T4 AI addition. T3/T4 are refused in scribe and assessment modes.</p>
          </div>
        )}
      </aside>
    </div>
  );
}
