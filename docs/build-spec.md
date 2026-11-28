# SCRIBE 3.0 — Prototype build spec

> Saved verbatim from the project owner's build prompt. Where this file and `docs/blueprint.md`
> disagree, this file wins.

You are building the working prototype of SCRIBE 3.0, an "academic knowledge compiler". It turns a
student's spoken or dictated explanation into structured, checkable academic work (equations,
derivations, diagrams, graphs, notation, prose). The student stays the author of every object.
The full spec is in docs/blueprint.md. Read it first, especially sections 4, 6, 7, 8, 10, 12–15.
Where this prompt and the blueprint disagree, this prompt wins.

## Non-negotiable principles
- One typed document model (AIR) with many renderers, not separate subject apps. Every node has the
  envelope from blueprint §6 (id, type, parent, order, role, spoken_names, payload, claims,
  derived_from, source{utterances,span,transform}, validation{status,checks}, confidence, version).
- The only way state changes is through typed ops (insert, delete, replace_subtree, set_attr, move).
  Ops are append-only and event-sourced, and every op stores its inverse so undo is always safe.
- Layer A is an append-only, SHA-256 hash-chained ledger of exactly what the student typed or said.
  Nothing ever edits it.
- Every transformation is classed T0–T4 (transcription, notation, polish, content correction, AI
  addition). Scribe and assessment modes reject T3/T4 in the op validator, whatever the model returns.
- "The LLM proposes, deterministic tools dispose." Only a deterministic checker may say Verified.
  Verdicts: verified | consistent | unchecked | conflict | invalid, always shown as a word plus an
  icon, never colour alone. A checker timeout (2 s budget) returns Unchecked, never a pass.
- Report, don't fix: a conflict names both locations, explains why and asks which one the student
  meant. Never auto-correct content.
- Never lose words: if parsing fails, keep the raw text, mark it amber and add it to the review queue.
- Modes are server-enforced capability profiles (blueprint §10 matrix): practice, scribe, assessment.
  Exam modes run notation-integrity checks only, ask about notation only, have no oral defence,
  tutoring or knowledge graph, and never submit automatically.
- The input is plain text from ANY keyboard (Whisper Flow, Gboard, OS dictation). It has no SDK, so
  assume none. Add our own in-app speech path (L2) using the Web Speech API as the prototype stand-in.
  Commands are separated from dictation by a Dictate/Command toggle or the prefix "Scribe,".
- The scribe/exam path must work fully offline: deterministic rule-based parser, local TTS, no cloud
  LLM. So the core compiler lives in TypeScript in the client.

## Stack
- web/: React 18 + TypeScript + Vite, PWA. KaTeX for display plus MathML for screen readers.
  speechSynthesis for read-back. Our own SVG renderers for FBD, graphs, staff, swara grid and
  flowchart. Vitest for tests.
- backend/: FastAPI + Pydantic + SymPy (verification), with Pandoc for DOCX (real Word equations)
  and PDF. Use SQLite for the prototype behind a repository layer. Write
  supabase/migrations/001_init.sql from blueprint §13, with the append-only triggers and the
  T3/T4 exam guard trigger.
- Optional Claude parse path (ANTHROPIC_API_KEY): structured outputs can't take recursive schemas,
  so the model emits a FLAT list of nodes with parent ids, and the server rebuilds and validates the
  tree with Pydantic. Return the top 3 candidates. The app must work fully without a key.
- Exam session policy tokens are signed with Ed25519 and checked on every exam call. Errors are RFC
  9457 problem+json with codes policy_forbidden, stale_base, ambiguous_reference, unparseable,
  checker_timeout, session_closed.

## Build order (milestones; commit after each one, with tests passing)
M1 Core maths compiler (web/src/core):
  - Spoken-maths lexicon: plus, minus, times/into, over/divided by/by, "whole squared",
    "whole divided by", squared, cubed, "to the power of"/"to the", square root, open/close bracket,
    equals/is, sin/cos/tan/log/ln, "integral of … dx", "d by dx", half, Greek letters, "e to the x".
    Also accept symbol input (x², x^2). Add Tamil and Hindi equivalents (கூட்டல், கழித்தல்,
    பெருக்கல், வகுத்தல், சமம், வர்க்கம், அடைப்பு திற/மூடு; barabar, guna, bhag, varg).
  - Pratt parser producing N-best candidates for the real ambiguities (denominator scope, exponent
    scope). Materiality test: numeric probing at random points (plus symbolic checks in the
    backend). Ask ONLY when the candidates differ, e.g. "Divided by the whole of x minus one, or
    divided by x and then minus one?" Equivalent candidates never interrupt.
  - AST → LaTeX, AST → speech at three levels (brief, detailed, structural), with sub-node ids so
    "the denominator" is addressable.
  - Symbolic differentiation, a simplifier (collect like terms), factor-out, and numeric equivalence.
M2 AIR store: ops, inverses, undo/redo, base_seq, ledger hash chain, op validator, mode policy,
   grounding check (exam modes need 100% of output mapped to source spans or registered notation
   transforms), dependency DAG so an edit re-validates and re-renders only downstream nodes.
M3 Speak-to-Edit command compiler: read (brief/detailed/structural, "read what changed"),
   navigate, edit ("change the denominator to x plus one", "in the final answer take e to the x
   common"), undo ("undo the last three"), status, and check/explain (practice only). "It"/"that"
   resolve to the last touched node. Deletes of more than one object need spoken confirmation.
   After every edit, read back only what changed.
M4 Demo 1, Maths (build first; everything reuses it): "Integrate x e to the x dx. By parts, u equals
   x, dv equals e to the x dx. So du is dx and v is e to the x. The integral is x e to the x minus
   the integral of e to the x dx, which is x e to the x minus e to the x plus C."
   → a 4-step derivation. Each step is checked by differentiating and comparing with the integrand
   (Verified). The error variant "plus e to the x" must produce exactly: "The derivative of this
   result is x e^x + 2e^x, not x e^x." Edit "take e to the x common" → Verified equivalent → undo.
M5 Demo 2, Physics (the hero demo, showing all 8 innovations): block on a rough incline. Rule-based
   claim extraction (forces, directions, motion, parameters) gives 5 linked projections: prose,
   equations ending a = g(sinθ − μcosθ), a free-body diagram DERIVED from force claims, a v–t graph
   DERIVED from the equation, and a variables + units table. Checks: dimensional analysis
   (Verified), FBD vector sum vs ΣF = ma (Verified), graph slope = a (Verified), prose vs claims
   (Consistent). Conflict: "friction acts down the slope" → "Sentence 3 puts friction down the slope,
   but the block moves down the slope and kinetic friction opposes motion. Which do you mean?"
   Cascade: "Add an applied force F up the slope at the centre" → FBD updates and the equations are
   flagged stale ("doesn't include the new force F"). "Make the angle 30 degrees" refreshes only the
   affected nodes. Oral defence (practice only, labelled Experimental): "Why does a larger μ reduce
   the acceleration?", with feedback that quotes the student's words. Tamil variant: Tamil input,
   English output, Tamil read-back (glossary marked "needs teacher review").
M6 Demo 3, Music: Mayamalavagowla sarali varisai 1 in Adi tala (8 aksharas, 4+2+2). Swara grid,
   Western staff with S = C (C D♭ E F G A♭ B C), WebAudio playback labelled "plain tones, without
   gamakas". Meter check (rational sums) is Verified, raga membership is Consistent. "Change the
   fourth swara to Ma2" → anya-swara warning; "make the fourth note F sharp" maps to the same event.
   Export MusicXML and MIDI.
M7 Demo 4, Code: binary search dictated in plain English → pseudocode + Python + flowchart from one
   IR, with CFG comparison. Tests run in an in-browser sandbox (Pyodide, or an IR interpreter as
   fallback), labelled student vs AI. The bug "if mid is less than the target, set high to mid minus
   one" fails, and the failure is localised (spectrum-based) to the pseudocode and code lines.
   "Change the loop condition to low less than or equal to high" updates all three views.
M8 Demo 5, Writing: Green Revolution answer with the self-correction "in the 1970s, no wait, in the
   late 1960s" (T0). Structure it into headings, paragraphs and a list of effects. Show T2 polish as a
   diff. The claim diff catches "many farmers" → "most farmers", reclassifies it as T3 and holds it
   for approval. "Make it a 150-word exam answer" lists the claims it would drop, and the student
   approves each cut. Any simulated polish must be labelled as simulated when no API key is set.
M9 Exam flow + exports: an examiner console stub (approve questions, sign-off), a timer with
   compensatory time, and an answer-script export with ledger hash, original-intent transcript and
   transformation report. Exports: LaTeX, HTML, Markdown, AIR JSON, DOCX/PDF via backend Pandoc.

## UI and accessibility (blueprint §9)
WCAG 2.2 AA. Every action has a keyboard path and a voice path, with no drag required. Use ARIA live
regions (polite for progress, assertive for clarification questions), "Where am I?", 44 px targets,
visible focus, prefers-reduced-motion, and adjustable TTS rate. Diagrams get structural text
descriptions generated from the scene graph. Layout: a left rail (demos, mode switch), a centre
(dictation box, Dictate/Command toggle, mic, document), and a right panel (verdicts, review queue,
provenance: Layer A vs B, "show only AI-touched", restore original). Each demo has a "Play next
step" script runner so it can be presented live.

## Quality bar
- Vitest: parser golden tests (at least 60 utterances, including Indian-English forms), the
  property tests "render → parse gives the same AST" and "op then inverse is identity", every demo's
  scripted flow end to end, and policy tests (T3/T4 rejected in scribe/assessment).
- pytest: SymPy checkers, op validator, policy token signing, the exam guard, all endpoints.
- Run the app and click through all 5 demos in every mode before you call a milestone done.
- Be honest in the UI: tag features Proven/Proposed/Experimental as the blueprint does, and never
  label anything Verified that a deterministic checker didn't verify.

## Deliverables
A README with one-command setup (`npm run dev` for the web app, `uvicorn` for the backend), a
`make test` target, a 3-minute demo script for the physics hero demo, and a short list of what's
stubbed vs real. Start by reading the blueprint, then show me your plan and file tree before writing
code, then work through the milestones in order.
