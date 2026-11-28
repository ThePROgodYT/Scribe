# SCRIBE 3.0 — Product, Research & Architecture Blueprint

As of 2026-11-28. Restored from the original Claude Docs version, which is no longer reachable;
the two diagrams are redrawn as Mermaid.

SCRIBE is a compiler from spoken explanation to verifiable academic artefacts: build it as one
typed document model with many renderers, not as many AI features. Every technical claim below is
tagged **[Proven]** (shipping, documented technology), **[Proposed]** (our design, buildable with
known methods) or **[Experimental]** (needs research before we can promise it).

---

## 1. Executive summary

Build SCRIBE as a compiler: one typed document model (AIR), one provenance ledger, and many
renderers and validators. Take it to India through accessible practice and internal exams, and seek
board approval only after that.

- **The gap is real and specific.** We found no product that combines four things: voice input
  producing structure across subjects, validation, Indian languages, and exam-grade provenance
  (section 11).
    - Phoenix is closest on maths, but works in English only.
    - Equatio is strong on maths input but expensive.
    - MCC Chennai's AI scribe handles prose only.
- **The core is a compiler, not a chatbot.**
    - The **Knowledge Compiler** parses an explanation into typed AIR nodes and claims.
    - The **Consistency Engine** derives what it can and lifts the rest back into claims to
      compare. Only deterministic checkers may say *verified*.
    - **Semantic Lock** classifies every change from T0 to T4. Exam modes reject T3 and T4 changes
      and require 100% grounding in the student's words.
- **The input is plain text.** The App Store "Whisper Flow" (Butterfly AI) is a dictation keyboard
  with no SDK.
    - SCRIBE accepts text from any keyboard and adds its own speech path.
    - It also needs an **offline on-device exam build**, because CBSE allows computers only without
      internet.
- **Timing favours technology.** The 2025 DEPwD guidelines put voice-recognition software ahead of
  human scribes, but they are on hold until 31 Dec 2026. CBSE, NIOS and CISCE already allow
  computers in some form. Problems with human scribes are well documented.
- **The business is B2B, and free for students with disabilities.** DPDP's children's rules push
  toward selling to institutions, because B2C edtech can't use the education exemption. The
  knowledge graph stays off for minors until counsel clears it.
- **Prototype plan.** Build maths first, because its parser, validator and edit loop are reused by
  every other demo. Physics is the hero demo, the only one that shows all eight innovations in one
  flow.
- **The moat** is exam approvals, a consented dataset of spoken STEM in Indian languages, and
  curriculum-mapped validators, not the feature list.

### Decisions needed now

- [ ] Confirm which products "Scribe Smart+" and "Phoenix" meant (section 11).
- [ ] Approve maths-first, with physics as the hero demo (section 15).
- [ ] Choose 2 NGO co-design partners and start recording the corpus with consent.
- [ ] Brief counsel on DPDP for minors and on CBSE's "computer without internet" rule.

---

## 2. Problem statement

To show what they know, a student has to use a different input tool for each kind of academic
content. Every one of those tools assumes the student has working hands, has working eyes and is
fluent in English.

A single physics answer can need prose, an equation editor, a diagram tool and a graph tool. Each
has its own interface and its own learning curve, and none of them talks to the others. We call
this the **representation tax**: the effort of turning understanding into notation, which has
nothing to do with the understanding itself.

### Who pays the tax

| Learner group | Barrier today | What SCRIBE removes |
| --- | --- | --- |
| Blind and low-vision students | Equation editors and diagram tools are visual and pointer-driven. Human scribes are scarce and vary in quality. | Speaking structure directly, spoken read-back of every object, and diagrams narrated as structured descriptions |
| Students with motor impairments | Typing, drawing and fine pointer control are slow or impossible | Voice for both creating and editing, with no drag-and-drop needed |
| Students with dyslexia or dysgraphia | Spelling and formatting effort crowds out reasoning | Students dictate their reasoning; SCRIBE formats it, with every change visible |
| Multilingual students | Students reason in Tamil or Hindi but must answer in English notation and prose | Students think in one language and produce output in another, with a trace back to the original |
| Students who explain well verbally | Written output undersells what they understand | A spoken explanation becomes a structured artefact |

### Why today's tools don't solve it

- **Voice typing produces strings, not structure.** "x plus two squared over x minus one" has at
  least three readings, and a dictation engine cannot ask which one the student meant.
- **General AI assistants solve the problem for the student.** That makes them unusable in an exam
  and harmful to learning. They also rewrite meaning silently.
- **Subject tools are islands.** An equation in one tool and a graph in another can contradict each
  other, and nothing notices.
- **Nothing records provenance.** Neither an examiner nor the student can tell which words were the
  student's and which were the machine's.

The gap isn't speech recognition, which is largely solved for English and improving fast for Indian
languages. The gap is everything that happens after the words arrive: understanding them,
structuring them, checking them and staying faithful to what the student said.

---

## 3. Product positioning

SCRIBE creates and owns a new category, the **academic knowledge compiler**. It compiles a spoken
explanation into typed, linked and checkable academic objects, and the student stays the author of
every one of them.

**Positioning statement.** For students who understand more than they can write down, SCRIBE turns
speech into correct academic notation, diagrams and prose. Unlike dictation tools, it understands
structure. Unlike AI tutors, it never answers for the student, and it can prove which words were
theirs.

**Promise:** Think it. Explain it. SCRIBE it.

| SCRIBE is | SCRIBE is not |
| --- | --- |
| A compiler: explanation in, structured artefacts out | A chatbot that answers questions |
| Faithful: it formats and checks, and every change is visible | A ghost-writer that "improves" content |
| Keyboard-agnostic: it takes text from Whisper Flow, Gboard or in-app speech recognition | A new speech engine |
| One document model with many renderers | A bundle of separate subject apps |
| Mode-aware: scribe, practice and assessment behave differently | One AI behaviour applied everywhere |

### Who it's for first

1. **Launch user:** a student with a disability in classes 9–12 who is preparing for board exams in
   maths, physics, computer science and long-form subjects, together with their special educator.
2. **Second wave:** multilingual students who reason in Tamil, Hindi or Telugu and must answer in
   English.
3. **Later:** university STEM, music academies, and anyone who prefers speaking to typing.

### Assumptions we challenge in the brief

- **"Universal across all disciplines" is the destination, not the launch.** The architecture is
  universal from day one. Subject coverage is earned one validator at a time.
- **Whisper Flow can't be the only input.** It is a small third-party keyboard from Butterfly AI
  LLC. It publishes no SDK, API or URL scheme, and its store listing names Hindi as its only Indian
  language. SCRIBE has to accept text from any dictation keyboard and also offer its own in-app
  recognition (see section 8).
- **Generating representations is the easy part; checking them is the product.** An output that
  hasn't been validated is labelled as unchecked, never as verified.
- **Exam mode has to be less capable than practice mode, on purpose.** A consistency warning during
  an exam amounts to a hint, so assessment mode turns that feedback off.

---

## 4. The eight core innovations as one compiler

The eight innovations are not features. They are the stages of a single compiler, and they share
two things: one document model (AIR, section 6) and one provenance ledger. One rule governs all of
them: **the LLM proposes and deterministic tools dispose.** Wherever a symbolic checker exists, an
LLM output must pass it before it is shown as correct.

| # | Innovation | Its job in the compiler | Core mechanism | Status |
| --- | --- | --- | --- | --- |
| 1 | Knowledge Compiler | Front end: parse explanation into AIR + claims | Schema-constrained LLM parse, then deterministic lowering (SymPy, RDKit, music21) | Proposed on Proven parts |
| 2 | Consistency Engine | Optimiser/checker across projections | Derive projections from one claim set; lift free-form output back to claims and compare | Proposed; cross-modal lifting Experimental |
| 3 | Semantic Lock | Source map + linker | Immutable utterance ledger, span-level provenance, claim-set diff | Proposed on Proven parts |
| 4 | Ambiguity Interruption | Parser error recovery | N-best parses + equivalence test decides if ambiguity is material | Proposed |
| 5 | Speak-to-Edit | Incremental recompilation | Referent resolution to stable IDs, typed patch ops, local re-render | Proposed; referent accuracy Experimental |
| 6 | Oral Defence | Test harness for understanding | Questions planned from unjustified claims; answers lifted to claims and compared | Experimental (misconception detection) |
| 7 | Multilingual Output | Language-neutral middle | Parse source language straight to AIR, realise in target language, read back in source | Proposed; Indic accuracy Experimental |
| 8 | Knowledge Continuity Graph | Persistent symbol table of the learner | Curriculum ontology + typed evidence events | Proposed; mastery calibration Experimental |

### 4.1 Knowledge Compiler — the core

1. **Normalise** the transcript. A spoken-maths lexicon maps "open bracket", "squared" and "whole
   divided by", plus Indian-English and Tamil equivalents, to tokens.
2. **Segment** the transcript into utterance spans and classify each span's intent: dictate,
   command, self-correction ("no, I mean…") or meta remark.
3. **Classify** the subject and the target representation (equation, derivation step, FBD, swara
   line, pseudocode).
4. **Parse** each span into typed AIR candidates. The LLM writes against a strict JSON schema for
   that node type, and the call returns the top 3 candidates with confidences. Claude's structured
   outputs don't accept recursive schemas, so the model emits a flat list of nodes with parent IDs,
   and the server rebuilds the tree and validates it with Pydantic.
5. **Lower** each candidate deterministically. Maths goes to a SymPy expression tree, chemistry to
   canonical SMILES, music to music21 streams, code to a Tree-sitter AST. A candidate that fails to
   lower is rejected, never shown.
6. **Extract claims** against the subject ontology. Claims are typed statements that every
   projection must respect.

*Example.* "Acceleration is the rate of change of velocity. Force equals mass times acceleration. If
mass is constant, increasing force increases acceleration." This compiles to:

- `Definition(a := dv/dt)`
- `Law(F = m·a)`
- `Conditional(given m constant ⇒ monotonic↑(a, F))`
- Concepts: acceleration, velocity, force, mass. The units come from the ontology: m/s², m/s, N, kg.

### 4.2 Cross-Representation Consistency Engine — the signature

It follows two principles; section 7 has the full design.

- **Derive, don't generate.** Wherever a projection can be computed, it is compiled from the claim
  set and never drawn freehand by the LLM. A trajectory graph comes from plotting the equations, and
  a free-body diagram from the force list. Those projections are consistent by construction.
- **Lift and compare.** The student's prose and anything else the model generated freely is parsed
  back into claims. Those claims are then compared with the computed set. A contradiction is
  reported against both of the exact elements involved.

### 4.3 Semantic Lock — the trust foundation

- **Layer A** is an append-only, hash-chained ledger of everything the student dictated, with
  timestamps. Nothing ever edits it.
- **Layer B** is the AIR document. Every node carries span links back into Layer A.
- **Every transformation is classed and logged:**

| Class | Example | Practice mode | Scribe / assessment mode |
| --- | --- | --- | --- |
| T0 Transcription | Words as spoken | Auto | Auto |
| T1 Notation | "x squared" → x² | Auto, visible | Auto, visible |
| T2 Language polish | Grammar, spelling | Auto, shown as diff | Only if the institution allows it |
| T3 Content correction | Changing a claim | Proposal only | Never |
| T4 AI addition | New sentence, new step | Proposal only, marked AI | Never |

- **Meaning check.** Before a T2 change is accepted, SCRIBE diffs the claim sets of the original and
  the rewrite. *Example:* the student says "mass is constant, so acceleration increases when force
  increases". A polish to "acceleration is proportional to force" quietly strengthens monotonic into
  proportional. The claim diff catches this, the change is reclassified as T3, and it waits for the
  student's approval.
- Students can restore the original for any node, compare the versions side by side, and filter the
  document to show only the AI-touched parts.

### 4.4 Ambiguity Interruption — reliability

- **Materiality test.** The parser keeps its top candidates. SCRIBE asks the student only when those
  candidates *mean different things*. It checks with symbolic simplification of their difference,
  then numeric probing at random points, canonical SMILES for chemistry, and total duration for
  music. Candidates that are equivalent never interrupt.
- *Example:* "open bracket x plus two close bracket squared divided by x minus one". Probing shows
  that (x+2)²/(x−1) and (x+2)²/x − 1 differ. SCRIBE asks: *"Divided by the whole of x minus one, or
  divided by x and then minus one?"* The student answers "first" or "second".
- **Interruption policy:**
    - It waits for a pause or sentence boundary and never cuts in mid-thought.
    - Non-blocking issues go to a review queue that is read out at the end. A missing unit on a
      final answer is one such issue.
    - There is a per-session question budget.
    - In assessment mode, SCRIBE asks only about notation, never about content.
- **Safe fallback:** if the student doesn't answer, SCRIBE keeps the top candidate, marks it amber
  and lists it in the review queue.

### 4.5 Speak-to-Edit — voice-first editing

1. Detect that an utterance is a command. Students use an explicit command toggle, or the prefix
   "Scribe," when using a keyboard (section 8).
2. **Resolve the referent** to a stable node ID. There are two indexes: a structural one
   (`eq3.rhs.denominator`, `staff1.m2.note4`, `algo.loop[1]`) and a spoken-name one ("equation
   three", "the mitochondria label"). "It" and "that" resolve to the last node that was touched.
3. Compile the command to a typed patch op: `replace_subtree`, `set_attr`, `move`, `insert` or
   `delete`.
4. Apply the op locally, re-render that node only, and re-validate the nodes that depend on it.
5. **Read back the result:** "Equation three: denominator is now x plus one." Every op has an
   inverse, so "undo" is always safe.

### 4.6 Oral Defence — educational (practice mode only)

- **Question planner.** It walks the claim graph and targets claims that are asserted but not
  justified, conditions that went unstated, and links between projections. Examples: "Why does this
  hold only when mass is constant?" and "What would the graph look like if mass doubled?"
- **Answer analysis.** The spoken answer is compiled into claims and compared with the expected
  justification. SCRIBE labels each comparison as one of four things: correct, missing step,
  contradiction with something said earlier, or a match to a curated misconception (for example
  "heavier objects fall faster").
- **Evidence-linked feedback.** Every judgement quotes the student's words and the claim it was
  compared with. There is never a bare score.
- **Difficulty.** The student chooses a level: recall, then explain, then transfer to a new
  situation.

### 4.7 Multilingual Thought, Universal Output — India-ready

- SCRIBE parses the source language directly into AIR. Maths, chemistry and musical symbols live in
  the AIR, so **they are never translated**, only realised.
- Terminology comes from curated bilingual glossaries per subject and board, and is never left to
  free translation.
- **Traceability.** Each English output sentence links back to the Tamil spans that produced it.
- **Read-back check.** SCRIBE realises the AIR back into the student's language and reads it aloud,
  and the student confirms. This turns the student into the verifier of the translation.
- Exam policy decides whether translation is allowed at all. Many accommodations require the answer
  in the language the student registered.

### 4.8 Personal Knowledge Continuity Graph — compounding value

- Concept nodes come from a curriculum ontology mapped to NCERT/CBSE syllabi, with cross-subject
  edges such as *derivative ↔ velocity ↔ rate of change*.
- Typed evidence events: **encountered, explained, demonstrated, uncertain, needs practice.**
- **Demonstrated** needs at least two independent evidence events in separate sessions. At least
  one of them must be a validated artefact or a passed oral-defence question. A single dictated
  answer never counts as mastery, and evidence decays over time.
- **User-owned.** The graph is opt-in, every evidence item can be viewed and deleted, and the
  student can export it. It is off in assessment mode, needs verifiable parental consent for anyone
  under 18, and is never used for advertising.

---

## 5. Universal subject coverage

Phase 1 covers four disciplines: mathematics, physics, computer science and long-form writing, plus
Western and basic Carnatic music. In each of these a mature open-source validator already exists,
or we can write a rule-based one. Chemistry follows in phase 2. Biology and geography come in phase
3, because their diagrams still need curated templates; generative drawing isn't reliable enough
yet. Versions below were checked on 2026-11-28.

| Discipline | Phase | AIR payload | Render | Validate | Export | Status and caveats |
| --- | --- | --- | --- | --- | --- | --- |
| Mathematics: algebra, calculus, matrices, statistics, trigonometry, ODEs, proofs | 1 | `math.*` operator tree | KaTeX 0.19 for fast display; MathJax 4.1 for speech and the explorer | SymPy 1.14: `simplify`, `equals`, `integrate`, `manualintegrate` for steps. Use the Lark LaTeX parser, because ANTLR silently part-parses `x -` as `x`. | LaTeX, MathML; Word equations via Pandoc | Libraries **Proven**. SymPy says general equivalence is undecidable, so we combine symbolic and numeric checks. Proof logic stays **Unchecked**; only the algebraic steps are verified. |
| Physics: equations, derivations, FBDs, ray and circuit diagrams, graphs, units | 1 | `math.*` + units, `diagram.fbd`, `diagram.ray`, `diagram.circuit`, `data.graph` | Our SVG scene renderer; function-plot or Plotly.js 4; schemdraw 0.23 for circuits | SymPy units, plus our own dimensional-consistency wrapper (no turnkey API exists); vector-sum rules; circuit simulation via ngspice WASM (EEcircuit, MIT) | SVG, PDF | FBD and graphs **Proposed**. Ray optics **Proposed** (geometric rules). CircuitJS is GPL-2.0, so use it only via iframe and after legal review. |
| Chemistry: formulae, reactions, mechanisms, organic structures, electron configuration | 2 | `chem.molecule` (SMILES), `chem.reaction`, `chem.config` | SmilesDrawer 2.4 (2D), Ketcher 3.21 (editor, runs without a server), 3Dmol.js 3.0 (3D), mhchem | RDKit 2026.09: sanitisation plus atom and charge balance. OPSIN 2.10 turns IUPAC names into structures (Java sidecar). Cached PubChem lookups (≤ 5 requests/s). | SMILES, Molfile, mhchem LaTeX | Libraries **Proven**. Curly-arrow mechanisms **Experimental**. |
| Biology and medical: anatomy, cells, histology labels, pathways, classification | 3 | `diagram.labelled` over a licensed base-illustration library; pathways as graphs | SVG templates; Mermaid 12 | Label vocabulary checked against the curriculum ontology; pathway graph structure | SVG, PDF | Template approach **Proposed**. Generated anatomical art **Experimental**, not shown as fact. |
| Computer science and engineering: code, pseudocode, algorithms, flowcharts, UML, ER, network and architecture diagrams | 1 | `code.*` + `diagram.flow`, `diagram.uml`, `diagram.er` | CodeMirror; Mermaid 12; Graphviz WASM (`@hpcc-js/wasm-graphviz`) | Tree-sitter parse; control-flow-graph comparison; Pyodide tests | Source files, PDF | **Proven** libraries. LLM-written Mermaid must be sanitised (a classDef CSS-injection CVE was patched in 11.15). |
| Music: Carnatic, Hindustani and Western notation; ragas, talas, chords, scales, rhythm, theory | 1 (Western + Carnatic basics) | `music.passage` events using our own swara IR, since no machine-readable Indian standard exists (iSargam is a research reference) | Verovio 6.4 (LGPL-3.0) or OpenSheetMusicDisplay 3.0 (BSD) for staff; our own swara-grid renderer; abcjs or Tone.js for playback | music21 10.5 for meter; our own tala and raga rule tables | MusicXML 4.0, MIDI, PDF | Western **Proven**. Swara IR **Proposed**. Humming to pitch (basic-pitch, CREPE) needs the L3 audio path and is **Experimental**. Gamaka transcription is still research-stage (CompMusic / compIAM). |
| Languages and humanities: essays, poetry, translation, grammar, literature, timelines, comparison tables | 1 | `text.*` with claim spans, `data.timeline`, `data.table` | ProseMirror | Claim diff (Semantic Lock); citation status | DOCX via Pandoc; tagged PDF | **Proven** libraries; claim diff **Proposed** |
| Geography and visual subjects: maps, charts, graphs, timelines, labelled illustrations, data tables | 3 | `data.map` (GeoJSON), `data.chart` (Vega-Lite spec), `data.table` | Map and chart libraries, chosen in phase 3 | Each chart is recomputed from its table, and the two must agree | SVG, PDF | **Proposed** |

### Cross-cutting choices the research changed

- **DOCX:** use Pandoc 3.14, which writes native Word equations (OMML). python-docx has no equation
  API.
- **Accessible PDF:** Pandoc with LuaLaTeX can produce tagged PDF/UA-2, but compliance must be
  validated separately, for example with veraPDF. WeasyPrint's PDF/UA output is "not guaranteed to
  be valid".
- **Question-paper OCR:**
    - Google Document AI covers 9 Indian languages but reads handwriting in only 3 (Hindi, Marathi
      and Bengali).
    - 2026 benchmarks show vision LLMs make structural errors in maths OCR.
    - The examiner's question-approval step (section 10) is therefore mandatory, not optional.
- **Document editor:** ProseMirror needs an ID-attribute plugin, because splitting or pasting a
  block duplicates its IDs. Lexical's node keys aren't stable across sessions, so AIR IDs live in
  our own attributes.

---

## 6. Universal Academic Intermediate Representation (AIR)

AIR is a graph of nodes. Every node shares one universal envelope, but each node type has its own
payload. Subjects therefore share identity, provenance, validation and editing, and nothing forces
them into one data shape. **[Proposed]**

### Why one generic JSON fails

The subjects have structures that don't fit each other, and each structure is what makes its
validators possible:

- Maths is a tree with algebraic semantics.
- Music is a time-ordered stream with meter and voices.
- A diagram is a scene graph that combines geometry with semantic roles.
- A molecule is a graph with valence rules.
- Prose is ordered text with spans.

Flatten them into one schema and you lose the checkers. So each payload kind maps to a proven
interchange standard, and AIR stores the canonical form plus derived caches.

| Payload kind | Canonical form in AIR | Interchange / export | Status |
| --- | --- | --- | --- |
| `math.*` | Operator tree with node IDs, equivalent to a SymPy expression | LaTeX, MathML (Presentation + Content), OMML for DOCX | Proven libraries |
| `chem.*` | Molecular graph as canonical SMILES; reactions as reactant/product lists | SMILES, Molfile, mhchem | Proven libraries |
| `music.*` | Event stream: pitch or swara, duration as a rational, measure or tala anga | MusicXML, MIDI, a custom swara format | Western proven; Carnatic encoding experimental |
| `diagram.*` | Semantic scene graph (entities, relations, roles), with layout computed from it | SVG, Mermaid, Graphviz DOT | Proposed |
| `code.*` | Source text plus a cached Tree-sitter AST | Source files, pseudocode, flowchart | Proven libraries |
| `data.*` | Typed table, plus chart specs that reference columns | CSV, Vega-Lite | Proven |
| `text.*` | Rich-text blocks with span marks | HTML, DOCX, Markdown | Proven |

### The three layers of AIR

1. **Document layer:** the ordered tree the student sees, Document → Question → Answer → blocks.
   Block types are Paragraph, Equation, Derivation, Figure, Code, Score and Table.
2. **Semantic layer:** the claim graph, made of concepts, claims, assumptions, variables and units.
   `expresses` edges link each claim to the document nodes that state or depict it, and this layer
   is where consistency is checked.
3. **Provenance layer:** utterance spans, typed transformations and versions (Semantic Lock).

### The node envelope

```json
{
  "id": "n_01JD8Q4K7Z",            "//": "ULID; stable, never reused",
  "type": "math.equation",
  "schema": "math.equation@1",
  "parent": "n_01JD8Q3W1A",
  "order": "a3",                  "//": "fractional index: insert without renumbering",
  "role": "derivation.step",
  "spoken_names": ["equation three", "the integral"],
  "payload": { "...": "type-specific, see below" },
  "claims": ["c_01JD8Q5B2M"],
  "derived_from": ["n_01JD8Q2C9X"],
  "source": { "utterances": [{ "id": "u_77", "span": [12, 58] }], "transform": "T1" },
  "validation": {
    "status": "verified",        "//": "verified | consistent | unchecked | conflict | invalid",
    "checks": [{ "checker": "sympy.equiv", "result": "pass", "detail": "d/dx of step 4 = integrand" }]
  },
  "confidence": { "parse": 0.94, "alternatives": ["alt_12"] },
  "lang": { "source": "ta", "render": "en" },
  "version": 7
}
```

### Payload examples

```json
{ "math.expression": {
    "tree": { "id": "t1", "op": "Divide", "args": [
      { "id": "t2", "op": "Pow", "args": [ { "id": "t3", "op": "Add", "args": ["x", 2] }, 2 ] },
      { "id": "t4", "op": "Add", "args": ["x", -1] } ] },
    "cache": { "latex": "\\frac{(x+2)^2}{x-1}", "speech_en": "fraction, x plus 2 squared, over x minus 1" } },

  "music.passage": {
    "system": "carnatic", "raga": "mayamalavagowla",
    "tala": { "name": "adi", "aksharas": 8, "angas": [4, 2, 2] },
    "events": [ { "id": "e1", "swara": "S", "sthayi": 0, "dur": [1, 1] },
                { "id": "e2", "swara": "R1", "sthayi": 0, "dur": [1, 1], "gamaka": null } ] },

  "diagram.fbd": {
    "body": { "id": "b1", "label": "block", "shape": "box" },
    "forces": [ { "id": "f1", "label": "mg", "claim": "c_weight", "dir_deg": 270, "at": "centroid" },
                { "id": "f2", "label": "N",  "claim": "c_normal", "dir_deg": 90,  "at": "contact" } ] } }
```

The claims behind those nodes are typed too: `{id, kind: definition | law | equation | conditional
| assumption | observation | unit_binding | relation, args, scope.conditions, expressed_by: [node
ids]}`.

### The edit model

- **Operations are the only way state changes.** Each op is `{op_id, actor: student | system |
  ai_proposal, kind, target, before, after, inverse, parent_op}` and is stored append-only (event
  sourcing). The current document is a cached fold of those ops. **[Proven pattern]**
- **Sub-node addressing.** Every node inside a payload has its own local ID: tree nodes, notes,
  forces and AST nodes alike. "Change the denominator" therefore targets `n_…/t4` and nothing else.
- **Incremental recompilation.** `derived_from` edges form a dependency DAG, the way a build system
  does. An edit marks only the downstream nodes stale, and the system re-renders and re-validates
  just those. *Example:* edit `n_eq3` and `n_graph1`, which plots it, refreshes, while the 40 other
  nodes stay untouched.
- **Accessibility is part of the type contract.** Every payload type must implement `speak(level)`
  (brief, detailed or structural) and `describe()` for screen readers. A type without them can't
  ship.

---

## 7. Cross-representation validation design

Every representation is checked against a single claim set, and each check is done by a named
checker that returns one of five verdicts. The word **verified** is reserved for deterministic
checks. An LLM's judgement can at most earn **consistent**. **[Proposed]**

### The loop

1. **Build the canonical claim set** from the student's explanation and their own equations
   (section 4.1).
2. **Derive what can be derived.** Graphs come from equations, free-body diagrams from force claims,
   flowcharts from the pseudocode's control flow, and Western staff notation from the swara events.
   Derived projections are consistent by construction.
3. **Lift what was authored.** The student's prose, their dictated equations and any freely
   generated content are each parsed back into claims, with the source spans attached.
4. **Check** each pair through the checker registry below. Checks run asynchronously after the
   first render, and results stream in as they finish.
5. **Report, don't fix.** A conflict names the two exact places that disagree, explains the
   disagreement, and asks the student which one they intended. The engine never auto-corrects
   content.

### Checker registry

| Check | Compares | Tool | Best verdict |
| --- | --- | --- | --- |
| Algebraic equivalence | Equation vs equation, rewritten forms | SymPy `simplify`/`equals`, plus numeric probing at random points | Verified |
| Derivation step validity | Step n → step n+1 | SymPy: differentiate the antiderivative and compare it with the integrand; check rule-by-rule rewrites | Verified |
| Dimensional analysis | Every equation with bound units | SymPy units / dimension vectors | Verified |
| Graph ↔ equation | Plot features (intercepts, extrema, asymptotes) vs expression | Recompute numerically from the expression | Verified |
| Diagram ↔ force claims | FBD arrows vs ΣF = ma and stated directions | Vector-sum rule | Verified |
| Prose ↔ claims | The student's sentences vs the claim set | LLM lift with k-sample self-consistency, then pairwise entailment check | Consistent |
| Reaction balance | Chemical equations | Atom and charge counts via RDKit | Verified |
| Meter / tala | Note durations vs time signature or tala cycle | Rational duration sums (music21 or custom) | Verified |
| Raga membership | Swaras used vs the raga's arohana/avarohana | Rule table, with a warning (not an error) for vakra or anya swaras | Consistent |
| Code ↔ pseudocode ↔ flowchart | All three | Compile each to a control-flow graph and compare the graphs, then run tests in a sandbox | Verified for structure; consistent for behaviour |

### Verdict levels

Verdicts are always shown as words and an icon, never by colour alone.

| Verdict | Meaning | What the student sees |
| --- | --- | --- |
| **Verified** | A deterministic checker passed | "Verified: units balance (SymPy units)" |
| **Consistent** | A heuristic or LLM comparison found no conflict | "No conflicts found (AI check)" |
| **Unchecked** | Generated, but no checker applies, or a check timed out | "Not checked" |
| **Conflict** | Two places disagree | Both locations, why they conflict, and a question |
| **Invalid** | The object breaks its own type's rules | "Unbalanced: 3 O on the left, 2 on the right" |

### Worked example: projectile motion (practice mode)

- The student says: *"Horizontal velocity stays constant. Vertical acceleration is g downwards."*
  SCRIBE records the claims `a_x = 0` and `a_y = −g`.
- The student then dictates: *"x equals u cos theta t plus half g t squared."* Lifting this equation
  gives `a_x = g`.
- SCRIBE reports a **conflict**: "Sentence 2 says horizontal velocity is constant, but equation 1
  has horizontal acceleration g (the ½gt² term). Which do you mean?"
- The trajectory graph and the FBD are derived from whichever claim the student keeps, so they
  can't drift.

### Music example

The written explanation says that Mayamalavagowla uses R1 and D1, but the notation contains R2.
SCRIBE reports a conflict on note `e7` and on the sentence, and both the staff notation and the
audio stay linked to the same events.

### Guardrails

- **Mode gating.** Content-level checks are visible only in practice mode. In scribe and assessment
  modes the engine runs only *notation-integrity* checks, such as balanced brackets or an expression
  that won't parse, because those are part of faithful transcription and not feedback.
- **Timeouts.** Symbolic simplification can hang. Each check has a budget of 2 seconds by default,
  and a check that runs out returns *Unchecked (timeout)*, never a pass.
- **Confidence.** Every verdict stores the checker name, its version and its inputs, so it can be
  audited and replayed.

---

## 8. Voice interaction design

SCRIBE treats every dictation keyboard, Whisper Flow included, as something that produces text and
nothing more. Commands, read-back and clarification are all designed within that limit, and SCRIBE
turns on its own microphone only where text alone isn't enough.

### Input layers

| Layer | Source | What SCRIBE receives | Used for | Status |
| --- | --- | --- | --- | --- |
| L1 Keyboard dictation | Whisper Flow (iOS; other platforms per its site), Gboard voice typing, Wispr Flow, OS dictation | Text inserted into the focused field, in bursts | Answer dictation in practice mode, and in exam modes where policy allows | Proven keyboard behaviour; **no integration assumed** |
| L2 In-app speech | Browser microphone → server speech-to-text (STT) chosen by our Indic evaluation | Text with word timings and confidence | Eyes-free continuous sessions, hands-free commands, raw transcripts for exams | Proposed |
| L3 Audio analysis | Same microphone → pitch tracker | Pitch contour and note onsets | Humming or singing a melody | Experimental |
| L4 Non-voice | Hardware keyboard, switch access, screen-reader gestures | Key events | Navigation, fallback editing | Proven |

### What L1 can't give us, and how we design around it

- **No audio, no word confidence, no timestamps.** Material-ambiguity detection therefore works on
  the text alone (section 4.4). Wherever confidence matters, L2 is the upgrade.
- **No wake word.** A third-party keyboard can't listen for "Scribe". Commands are separated from
  dictation in three ways:
    1. A large **Dictate / Command toggle**, reachable by a single tap, a hardware key or a switch.
    2. A typed or spoken **prefix**: text that begins "Scribe," is parsed as a command.
    3. An **intent classifier** as a backstop. A destructive command it detects always asks for
       confirmation.
- **The keyboard may already have changed the words.** AI keyboards auto-punctuate, format numbers
  and remove disfluencies, so a student's "x squared" can arrive as "x²". SCRIBE accepts both forms.
  Semantic Lock records Layer A honestly as "text as delivered by keyboard X" and doesn't claim it
  is a verbatim transcript.
- **Exam consequence.** If an institution needs a verbatim record of what was spoken, the session
  must use L2, where SCRIBE captures the raw transcript itself. Institution policy decides this.

### Command grammar

Commands are natural language, compiled into canonical intents. Students never have to memorise a
syntax.

| Intent | Examples | Allowed in |
| --- | --- | --- |
| Read | "Read question 3", "read equation 2 slowly", "read what changed" | All modes |
| Navigate | "Next question", "go to step 4", "go into the denominator" | All modes |
| Edit | "Change the denominator to x plus one", "move the mitochondria label right", "make the fourth note G sharp" | All modes; content still comes from the student |
| Undo / compare | "Undo", "undo the last three", "compare with what I said" | All modes |
| Status | "How much time is left?", "what's left to review?" | All modes |
| Check / explain | "Check my answer", "ask me about this", "why is this flagged?" | Practice only |

Any command that deletes more than one object, or changes something already reviewed, asks for
confirmation: *"Delete equation 3 and its graph? Say yes to confirm."*

### Read-back

- **Three verbosity levels:**
    - *Brief:* "x plus 2, squared, over x minus 1".
    - *Detailed:* "fraction: numerator … end numerator".
    - *Structural:* "a fraction with 2 parts", which can then be explored part by part.
- **Equation exploration.** The student moves through an expression tree by voice or arrow keys.
  This uses MathJax 4's speech-rule engine. That engine's only Indian locale is Hindi, and MathCAT
  has no Indian locale, so SCRIBE must write its own Tamil, Telugu and Indian-English rule sets
  **[Proposed; a real build cost]**.
- **After every edit,** SCRIBE reads back only what changed, then waits for "okay" or "undo".

### Clarification patterns

1. **Binary choice:** "The whole of x minus one, or x and then minus one?"
2. **Slot fill:** "What unit is the 9.8?"
3. **Echo confirm,** for low confidence on any single token: "Did you say R1 or R2?"

### Spoken progress and latency targets

- **Progress after each answer:** "Saved. Question 3: 240 words, 2 equations, 1 item to review."
- **Latency targets [Proposed]:**
    - Text to first rendered draft: under 1.5 s at the median.
    - Validation verdicts: under 5 s.
    - Read-back: audio starts within 700 ms, using streaming text-to-speech (TTS).

---

## 9. Accessibility design

Accessibility is part of the definition of each AIR type. No object type ships until it can be
spoken aloud, navigated by keyboard and described to a screen reader. The target is WCAG 2.2 AA,
plus India's ICT accessibility standard (IS 17802) and the RPwD Act's ICT provisions. Counsel
should confirm the exact clauses.

### Eyes-free operation

- **Every action has a voice path and a keyboard path.** Nothing needs a pointer, a drag or seeing
  the screen. Each drag has an alternative as well (WCAG 2.5.7).
- **State is announced through ARIA live regions.** Progress messages are *polite* and
  clarification questions are *assertive*. "Where am I?" always answers with the question, the block
  and any pending reviews.
- **Screen readers:** TalkBack, VoiceOver, NVDA and JAWS are all supported. Equations are exposed as
  MathML for screen readers. MathCAT has been built into NVDA since 2026.1. MathJax 4's hidden
  MathML turns off its own speech output, so SCRIBE uses KaTeX's MathML output for screen readers
  and its own speech for read-back.

### Diagrams that can be read

- Diagrams are generated from the semantic scene graph, so the text alternative is *structural*
  rather than an alt-text afterthought: "Free-body diagram: block, 2 forces. Weight mg, downward, at
  the centre. Normal force N, upward, at the contact surface."
- Students can navigate the description as a tree: next force, then that force's attributes.
- Graphs come with a data-table view, plus a sonification option where pitch follows y.
  Sonification is **[Experimental]**.

### Braille and tactile output

- Export to braille-ready files via Liblouis. Bharati Braille tables cover Indian scripts.
  **[Proposed; tables to verify per language]**
- Maths can be output as Nemeth or UEB braille via MathCAT. **[Proposed]**
- Tactile graphics can be exported as simplified SVG for swell paper or embossers.
  **[Experimental]**

### Visual, motor and cognitive

| Need | Design response |
| --- | --- |
| Low vision | High-contrast themes, zoom to 400% with reflow, no information carried by colour alone, focus that is always visible |
| Dyslexia | Font and spacing choices, a read-along highlight, original vs polished view |
| Motor | Switch access, targets of 44 px or more, no timed gestures, voice for every edit |
| Vestibular | Respects `prefers-reduced-motion`; animations and simulations can be paused |
| Cognitive load | One task per screen in exam modes, consistent phrasing, no surprise layout changes |
| Speech | Adjustable TTS rate, voice and pitch; pause, repeat and spell out |

### Every important action gets a confirmation the student can understand

| Action | Spoken confirmation |
| --- | --- |
| Answer saved | "Saved question 3. 2 items to review." |
| Edit applied | "Equation 3 denominator is now x plus 1. Say undo to revert." |
| Destructive edit | "This deletes equation 3 and its graph. Say yes to confirm." |
| Mode change | "Practice mode. Checking and questions are on." |
| Export | "PDF ready: 4 pages, 6 equations, 1 diagram description." |

### How we test it

- Every release runs automated axe-core checks and a manual test matrix across 4 screen readers and
  2 platforms.
- The release gate is task completion by blind, low-vision and motor-impaired student testers,
  recruited through NGO partners and paid for their time.

---

## 10. Examination integrity model

Modes are capability profiles that the server enforces. They are not settings in the user
interface. The exam modes work by taking capabilities away, and no prompt to the model can put them
back.

- **Practice mode** is for learning: feedback, oral defence and tutoring.
- **Scribe mode** follows an examining body's accommodation rules and does what a good human scribe
  does: it reads questions aloud, writes down what the candidate says, reads it back, and never
  prompts.
- **Assessment mode** is for tests an institution runs itself. Teachers can configure it, but the
  same no-solving guarantees always apply.

### Capability matrix

| Capability | Practice | Scribe | Assessment |
| --- | --- | --- | --- |
| Dictation, notation (T0–T1) | Yes | Yes | Yes |
| Language polish (T2) | Yes, shown as diff | Policy, default off | Teacher choice, default off |
| Content correction / AI additions (T3–T4) | Proposals only | **Never** | **Never** |
| Notation-integrity checks | Yes | Yes | Yes |
| Consistency / correctness feedback | Yes | **No** | **No** |
| Ambiguity questions | Content + notation | Notation only | Notation only |
| Oral defence, tutoring, sources | Yes | **No** | **No** |
| Translation of output | Yes | Policy | Teacher choice |
| Knowledge-graph writes | Opt-in | **No** | **No** |
| Read questions aloud | Yes | Yes | Yes |
| Timer and compensatory time | Optional | Yes | Yes |
| Automatic submission | Never | Never | Never |
| Examiner console and sign-off | — | Yes | Yes |

### How it is enforced (defence in depth)

1. **Signed session policy.** Each exam session is bound to a policy token signed by the
   institution, listing the exam, the candidate, the allowed capabilities and the compensatory
   minutes. Services check it on every call.
2. **Tool removal.** In exam modes the model is never given solving, retrieval or tutoring tools.
   Its system prompt limits it to transcription and notation.
3. **Op validator.** The model's output is not trusted. The AIR operation validator rejects any T3
   or T4 op in an exam session, whatever the model returned.
4. **Grounding check.** In exam modes every output token must map to a source span in Layer A or be
   a registered notation transform. **Grounding coverage must be 100%**, so an added step or a
   "helpful" word is rejected before the student ever sees it. **[Proposed]**
5. **Tamper-evident audit.** Utterances, ops, clarifications and integrity events go to a
   hash-chained ledger. Integrity events include the app going to the background, network loss and
   a change of input source.
6. **Device control.** Exams run under iOS Guided Access, Android screen pinning or an institution
   kiosk profile. SCRIBE logs every focus loss.
7. **Input-source policy.** If an institution doesn't allow audio to go to a third-party keyboard
   vendor, it can require L2, SCRIBE's own speech path, for exam sessions.

**Offline board-exam build.** CBSE allows a computer only without internet. Scribe mode needs only
transcription and notation, so it must run fully on-device: local STT, the deterministic notation
parser, local TTS and no cloud LLM. The ledger syncs after the exam. This makes the fast-path parser
strategic, not just a latency trick. **[Proposed]**

### Examiner workflow

1. The examiner uploads the question paper, then reviews and approves the extracted questions
   before exam day. The paper is encrypted at rest and released at the scheduled start time.
2. The candidate dictates under invigilation. SCRIBE replaces handwriting, not the invigilator.
3. The candidate reviews by read-back. Nothing is submitted automatically.
4. The examiner signs off and gets three things:
    - The **rendered answer script** as a PDF or DOCX, with a verification hash and QR code.
    - The **original-intent transcript**.
    - A **transformation report** listing every change with its class, timestamp and the
      clarification that justified it.

### Where the existing Exam Assistant capabilities go

| Existing capability | SCRIBE component |
| --- | --- |
| Upload question papers, OCR, document understanding | Ingestion service → Question nodes in AIR |
| Read questions aloud | `speak()` on Question nodes, with TTS |
| Continuous answer dictation | Input layers L1 or L2 |
| Question navigation | Navigate intents |
| Editing and read-back | Speak-to-Edit and read-back |
| Timer | Session service, with compensatory time from policy |
| PDF and DOCX export | Export service |
| Examiner workflow | Examiner console |
| No automatic submission | Policy invariant, enforced server-side |

**Approval gate.** Using SCRIBE in board exams needs explicit acceptance from each examining body.
Until then, pilots run in school internal exams and mock boards (section 16).

---

## 11. Competitor matrix

No product we found turns voice into structured output across several subjects, works in Indian
languages and has an exam-integrity mode. Strong maths dictation exists only in English.
Indian-language dictation produces plain prose. Exam scribe tools handle prose only. Prices are as
seen on 2026-11-28; *(unverified)* marks facts taken from search snippets or third parties rather
than the vendor's own page.

| Product | Verified strengths | Maths / STEM | Indian languages | Exam integrity | Price seen | Gap SCRIBE targets |
| --- | --- | --- | --- | --- | --- | --- |
| [Whisper Flow (Butterfly AI)](https://apps.apple.com/in/app/whisper-flow-ai-voice-keyboard/id6762070326) | AI dictation keyboard: speed and accuracy modes, filler removal, on-device and cloud modes | None | Hindi only, among 30+ languages | None | Free 2,000 words/week; ₹1,299/month; ₹5,900/year | **No SDK, API or URL scheme published.** It is a text source only. |
| [Wispr Flow](https://wisprflow.ai/india) | Dictation into any app; [voice API](https://api-docs.wisprflow.ai), invitation-only | None | Hindi, Hinglish | None | ₹400/user/month; 50% student discount | Prose only. The API is a possible L2 partner if they accept us. |
| [Microsoft Dictate](https://support.microsoft.com/en-us/office/dictate-your-documents-in-word-3876e05f-3fcc-418f-b8ab-db7ce0d11d3c) | Rich voice editing commands in Word | [Maths dictation](https://devblogs.microsoft.com/math-in-office/math-dictation/) in OneNote and PowerPoint only, English only, often mishears | Hindi; Tamil, Telugu, Marathi and Gujarati in preview | None | Microsoft 365 subscription | No structure in Word, no Indian-language maths |
| [Google Docs voice typing](https://support.google.com/docs/answer/4492226) / [Gboard](https://support.google.com/gboard/answer/17468539) | Free; Gboard Rambler cleans up text and handles code-mixed speech | None | Docs: 9 Indian languages (no Telugu). Gboard: most major languages | None | Free | Voice editing commands work in English only. No maths. |
| [Dragon Professional 16](https://dragon.nuance.com/dragon-professional) | Mature dictation and command-and-control on Windows | MathTalk add-on discontinued *(unverified)* | No Indian languages listed | Accepted by some test bodies *(unverified)* | About $700 one-time *(unverified)* | Windows-only, expensive, no STEM |
| [Equatio (Everway)](https://www.everway.com/en-gb/products/equatio) | Speech-to-maths, handwriting, LaTeX, chemistry tools, Desmos, equation alt text | Strongest incumbent for maths input | Unknown | None | Schools from £1,250 (150 seats); individual £250 | Maths and chemistry only. Accuracy is questioned in an [ASSETS '25 paper](https://arxiv.org/html/2508.07576v1). No consistency checking. |
| [Mathpix](https://mathpix.com/pricing) | Best-in-class maths, table and chemistry OCR; exports to LaTeX, DOCX and more | OCR, not voice | Not stated | None | Snip Pro from $4.99/month; API from $0.002/image | Useful as our question-paper OCR candidate, not a competitor on voice |
| [Phoenix (Assistivity)](https://assistivity.org) | LLM-interpreted maths dictation, voice editing, subproblem nodes | **Closest to our maths demo** | English only | None | Free beta | Maths only, desktop Chrome, targets motor disability, no validation |
| [Notability](https://intercom.help/notability/en-us/articles/16300172-notability-subscription-faq) / [Goodnotes](https://goodnotes.com/pricing) | Audio recording, transcription, handwriting-to-maths, AI summaries | Ink-based maths; Goodnotes Math AI solves problems | Interface not in Indian languages | None (Math AI solves for you) | Goodnotes from $11.99/year; Notability Plus from ₹799 | Voice is recording, not authoring |
| [MCC Voice Chat Scribe](https://www.dtnext.in/news/chennai/empowering-tool-mccs-ai-voice-scribe-to-write-exams-for-blind-students) | In-house AI exam scribe: dictation, navigation, replay; approved by the Controller of Examinations | None | English; designed for Tamil | Yes: restricted server, internal pilot | Not sold | **Proof that institutions will approve an AI scribe.** Prose only. |
| [Read&Write / ExamWritePad (Everway)](https://www.everway.com/en-gb/education/exams/) | UK JCQ-aligned "digital scribe" and exam reader | None | No | Yes (UK) | Not published | No STEM, no India focus |
| Diagram AI: [Napkin](https://www.napkin.ai/pricing), [Eraser](https://www.eraser.io/pricing), [Mermaid Chart](https://mermaid.ai/pricing), [BioRender](https://www.biorender.com/pricing) | Text-prompt diagrams; diagrams as code (Eraser, Mermaid) | Diagrams only | No | None | $9–$60/month | Visual-first, not screen-reader friendly, no checking |
| Music: [MuseScore](https://handbook.musescore.org/navigation/accessibility), Flat, Noteflight, Dorico; SwarShala, [Bandish Editor](https://github.com/Studio-kalavati/bandish-editor), CarMusTy | MuseScore works with screen readers; Indian notation tools exist | — | Bhatkhande and Carnatic typesetting (niche) | None | Free to $580 | No voice authoring; SwarShala's sing-to-notation claim is *(unverified)* |
| Accessible output: [MathCAT](https://daisy.github.io/MathCAT), Desmos, MathType | MathML to speech and Nemeth/UEB braille; Desmos audio trace | Output, not authoring | No Indian speech or Bharati braille maths seen *(unverified)* | — | Free to about €54 | These are **components we integrate**, not rivals |

**Not identified:** we found no product called "Scribe Smart+". The nearest matches are a site
describing an AI companion for exams (its page did not render) and Scribe4Me, which matches students
with *human* volunteer scribes. We aren't assuming what Scribe Smart+ does; the founding team should
confirm which product they meant.

### What this means

- **Whisper Flow is a keyboard, not a platform.** It publishes no developer integration, so SCRIBE
  stays keyboard-agnostic and builds L2. Wispr Flow's invitation-only API is worth an approach as an
  optional L2 provider.
- **The underserved combination** has four parts: (1) multi-subject structure, (2) validation,
  (3) Indian languages, and (4) exam-mode provenance. Each part exists somewhere; nobody has all
  four.
- **Fastest-moving threats:** Phoenix (open and research-backed), Equatio (distribution in
  schools), and Gboard or Microsoft if they add maths. Our response is depth they won't build:
  validators, exam provenance, and Indian-language STEM glossaries.

---

## 12. Technical architecture

The system has five layers and a single write path. Every input becomes a validated op on the AIR
document, and every other component reads from that document. **[Proposed]**

```mermaid
flowchart TB
  subgraph Clients
    SA["Student app<br/>React + TypeScript PWA<br/>Dictate / Command toggle"]
    IS["Input sources<br/>L1: dictation keyboard text (Whisper Flow, Gboard, OS)<br/>L2: in-app mic to STT"]
    EC["Examiner console<br/>Paper upload and approval<br/>Sign-off and reports"]
  end
  GW["FastAPI gateway<br/>REST + one WebSocket per document · JWT · signed exam policy on every call"]
  subgraph Pipeline["Compiler pipeline (section 4.1)"]
    N1[Normalise] --> N2[Classify] --> N3["Parse (LLM)"] --> N4[Lower] --> N5[Validate op]
  end
  subgraph State["State (Supabase Postgres + Storage)"]
    LA["Layer A ledger"]
    OL["Op log + AIR"]
    FI["Files"]
    SG["Speech gateway"]
  end
  subgraph Services["Services that read AIR and write ops"]
    V[Validators]
    R[Renderers]
    E[Speak-to-Edit]
    P[Practice tools]
  end
  Clients -- "text, commands, audio" --> GW
  GW -- "policy-checked calls" --> Pipeline
  Pipeline -- "validated ops only" --> State
  State -- "AIR and claims; edits return as ops" --> Services
```

Ambiguity questions, verdicts and read-back travel back to the client over the document's
WebSocket. The orchestrator that sequences the pipeline is deterministic Python, not an LLM.

### Component responsibilities

| Component | Responsibility | Technology | Status |
| --- | --- | --- | --- |
| Student app | Dictate and command fields, renderers, `speak()`, offline buffer | React, TypeScript, PWA; ProseMirror for text blocks; KaTeX/MathJax, Verovio, Mermaid | Proven tech |
| Examiner console | Paper upload, question approval, live sessions, sign-off | React | Proposed |
| Gateway | Auth, policy-token verification, rate limits, WebSocket fan-out | FastAPI, Supabase JWT | Proven tech |
| Ingestion | Question-paper OCR and question extraction into AIR | Vision LLM plus a maths-capable OCR (Mathpix-class), chosen by evaluation | Proposed |
| Compiler pipeline | Normalise → classify → parse → lower → validate op | Python workers, LLM structured outputs, SymPy, RDKit, music21, Tree-sitter | Proposed on proven libraries |
| Op validator / Semantic Lock | Transform classes, grounding, claim diff, hash chain | Python, plus Postgres `security definer` functions | Proposed |
| Validators | Checker registry; each check sandboxed with a time budget | SymPy, RDKit, music21, Pyodide sandbox | Proposed |
| Speech gateway | L2 streaming STT; TTS for read-back | Vendor picked by our Indic STEM evaluation | Proposed |
| Practice tools | Oral-defence planner, knowledge graph | LLM + Postgres | Experimental |
| State | Postgres, Storage, job queues | Supabase (Postgres, Storage, Queues) | Proven tech |

### Agent architecture

Agents are narrow, typed functions, not autonomous chat agents. Each one declares an input schema,
an output schema, the tools it may use and the modes it runs in. Route and parse with a small fast
model (for example Claude Haiku 5.5), and use a stronger model (for example Claude Sonnet 5.5) for
claim lifting and oral defence. Evaluate both per task against the golden corpus.

| Agent | Input → output | Tools | Modes |
| --- | --- | --- | --- |
| Intent router | Utterance → {intent, subject, target type} | None | All |
| Subject parsers (maths, physics, chemistry, music, code, prose) | Span → top 3 AIR candidates | Lowering libraries | All |
| Command compiler | Command + focus → typed ops | AIR referent index | All |
| Clarifier | Non-equivalent candidates → one spoken question | Equivalence checker | All (exam: notation only) |
| Claim lifter | Node → claims | Ontology lookup | Practice |
| Realiser | AIR → prose in the target language | Bilingual glossary | Practice; exam by policy |
| Defence examiner | Claim graph → question; answer → judgement with evidence | Misconception library | Practice |

### Error handling

- **Never lose words.** If parsing fails, SCRIBE keeps the raw text, marks it amber and lists it
  for review. Capturing dictation never waits on compilation.
- **LLM outage or slowness.** A deterministic fast-path parser handles common spoken maths.
  Everything else queues for recompilation, and the student hears "Saved. Formatting will catch
  up."
- **Checker timeout:** the verdict is *Unchecked*, never a pass.
- **Concurrent edits:** the `base_seq` rebase, retried once, and then the student is asked.
- **Network loss:** the offline buffer keeps `client_seq`. In exams, the examiner is notified and
  the policy decides what happens to the timer.
- **Every error has a spoken message**, not just a visual toast.

### Security and privacy

- **Data residency in India:** use Supabase's Mumbai region. LLM and STT vendors must contractually
  commit to zero retention and no training on student data, and every vendor is checked for this
  before contract.
- **Encryption:** TLS everywhere and encryption at rest. Exam papers are encrypted under keys
  released at the scheduled start time.
- **Access control:** RLS on every table, least-privilege service roles, and exam policies signed
  with Ed25519.
- **Prompt injection:** question papers and student text are treated as data, never as
  instructions. Parsers have no tools that act, and output leaves only through schemas and the op
  validator.
- **Code execution:** student code runs in the browser in Pyodide, with no network access.
- **Children:** DPDP consent flows, data minimisation, and no tracking or advertising (section 16).

### Latency optimisation

- **Two-speed rendering.** The rule-based fast path renders common maths in under 300 ms. The LLM
  parse runs in parallel and replaces that render if it differs; when it does, the student hears
  the change.
- **Speculative compilation.** SCRIBE compiles keyboard text bursts after a 400 ms debounce.
- **Less work per edit:** incremental per-node re-rendering, and validators that run
  asynchronously.
- **Caching:** a cache from normalised utterance to parse, and prompt caching for system prompts and
  schemas.

### Testing strategy

1. **Golden corpus.** Spoken utterance → expected AIR, for each subject and language. It is recorded
   with consent by target users, and starts with 500 maths, 200 physics, 100 code, 100 music and 50
   essay items.
2. **Property tests:**
    - Rendering a parse and parsing it again gives the same AIR.
    - Any op followed by its inverse is the identity.
    - The equivalence checker agrees with ground truth.
3. **Semantic Lock audit.** Humans rate meaning preservation on every release, and any silent
   meaning change blocks the release.
4. **Exam red team.** Adversarial prompts try to get content added. The grounding check must reject
   100% of them.
5. **Accessibility:** axe-core, a manual screen-reader matrix, and task tests with users
   (section 9).
6. **Resilience:** load tests at 3× the largest pilot's peak concurrency, and a kill test that takes
   the LLM provider down in the middle of a mock exam.

---

## 13. Database schema (Supabase Postgres)

The schema is event-sourced. `utterances` and `ops` are append-only, hash-chained logs. `nodes` is
a materialised projection of the ops, kept for fast reads. Row-level security (RLS) scopes every row
to its owner, their institution and their mode. **[Proposed]**

```sql
-- Identity, consent, institutions
create table institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null, kind text check (kind in ('school','university','ngo','academy','coaching')),
  board text, state text, created_at timestamptz default now());

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  role text check (role in ('student','educator','examiner','guardian','admin')),
  institution_id uuid references institutions, preferred_lang text default 'en',
  is_minor boolean not null, kg_opt_in boolean default false, created_at timestamptz default now());

create table guardian_consents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references profiles, guardian_id uuid references profiles,
  method text, scope jsonb not null, granted_at timestamptz, revoked_at timestamptz);

-- Documents and exam sessions
create table documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references profiles, institution_id uuid references institutions,
  mode text check (mode in ('practice','scribe','assessment')) not null,
  title text, subject text, lang_source text, lang_render text,
  head_seq bigint default 0, created_at timestamptz default now());

create table exams (
  id uuid primary key default gen_random_uuid(), institution_id uuid references institutions,
  title text, paper_path text, questions_approved_by uuid references profiles,
  release_at timestamptz, policy jsonb not null);

create table exam_sessions (
  id uuid primary key default gen_random_uuid(), exam_id uuid references exams,
  document_id uuid references documents, candidate_id uuid references profiles,
  policy_token text not null, compensatory_minutes int default 0,
  status text check (status in ('scheduled','live','review','signed_off','void')),
  examiner_id uuid references profiles, signed_off_at timestamptz);

-- Layer A: original intent (append-only, hash-chained)
create table utterances (
  id bigserial primary key, document_id uuid references documents, seq int not null,
  input_layer text check (input_layer in ('L1','L2','L3','L4')), input_source text,
  lang text, text text not null, audio_ref text, word_conf jsonb,
  received_at timestamptz default now(), prev_hash bytea, hash bytea not null,
  unique (document_id, seq));

-- Edit log: the only writer of document state (append-only, hash-chained)
create table ops (
  id bigserial primary key, document_id uuid references documents, seq bigint not null,
  actor_kind text check (actor_kind in ('student','system','ai_proposal','examiner')),
  actor_id uuid, kind text not null, target_node text, before jsonb, after jsonb, inverse jsonb,
  transform_class text check (transform_class in ('T0','T1','T2','T3','T4')),
  status text check (status in ('applied','proposed','rejected','undone')),
  source_utterances bigint[], parent_op bigint, created_at timestamptz default now(),
  prev_hash bytea, hash bytea not null, unique (document_id, seq));

-- Layer B: materialised AIR
create table nodes (
  id text primary key,                           -- ULID
  document_id uuid references documents, parent_id text references nodes,
  order_key text not null, type text not null, schema text not null, role text,
  spoken_names text[], payload jsonb not null,
  validation_status text check (validation_status in ('verified','consistent','unchecked','conflict','invalid')),
  parse_conf real, version int not null, deleted boolean default false, last_op bigint);
create index on nodes (document_id, parent_id, order_key);

create table node_sources (node_id text references nodes, utterance_id bigint references utterances,
  span int4range, transform_class text, primary key (node_id, utterance_id, span));
create table node_deps (from_node text references nodes, to_node text references nodes,
  kind text default 'derived_from', primary key (from_node, to_node));

-- Semantic layer and validation
create table claims (id text primary key, document_id uuid references documents,
  kind text, args jsonb, conditions jsonb, concept_ids uuid[]);
create table claim_links (claim_id text references claims, node_id text references nodes,
  relation text check (relation in ('expresses','depicts','derives')), primary key (claim_id, node_id));
create table validations (id bigserial primary key, node_id text references nodes, node_version int,
  checker text, checker_version text, inputs_hash bytea, verdict text, detail jsonb, ms int,
  created_at timestamptz default now());
create table clarifications (id bigserial primary key, document_id uuid references documents,
  node_id text, question text, options jsonb, answer text, blocking boolean, answered_at timestamptz);

-- Oral defence (practice only)
create table defence_turns (id bigserial primary key, document_id uuid references documents,
  question text, target_claims text[], answer_utterance bigint references utterances,
  judgement jsonb, difficulty text, created_at timestamptz default now());

-- Knowledge continuity graph (opt-in)
create table concepts (id uuid primary key, key text unique, subject text, labels jsonb, curriculum jsonb);
create table concept_edges (from_id uuid references concepts, to_id uuid references concepts,
  kind text check (kind in ('prerequisite','related','same_as')), primary key (from_id, to_id, kind));
create table evidence_events (id bigserial primary key, user_id uuid references profiles,
  concept_id uuid references concepts,
  kind text check (kind in ('encountered','explained','demonstrated','uncertain','needs_practice')),
  source_document uuid references documents on delete cascade, source_node text,
  weight real, created_at timestamptz default now());
create table glossary_terms (id bigserial primary key, subject text, board text, lang text,
  term text, concept_id uuid references concepts);

-- Integrity and export
create table integrity_events (id bigserial primary key, session_id uuid references exam_sessions,
  kind text, detail jsonb, at timestamptz default now());
create table exports (id bigserial primary key, document_id uuid references documents,
  format text, storage_path text, sha256 bytea, created_at timestamptz default now());
```

### Rules the schema enforces

- **Append-only.** Triggers reject `UPDATE` and `DELETE` on `utterances`, `ops` and
  `integrity_events`. Writes go only through `security definer` functions, which compute the hash
  chain.
- **Exam guard in the database.** A trigger on `ops` rejects `transform_class in ('T3','T4')`
  whenever the document mode is not `practice`. That is the last line of defence after the op
  validator.
- **RLS.** Students can read and write their own practice documents. During a live exam session they
  can read their exam documents and append to them. Examiners can read sessions in their own
  institution, and nobody can update an exam log.
- **Erasure vs. immutability.** Deleting a practice document cascades to its logs and its evidence
  events. Exam records are kept for the institution's declared retention period and then purged,
  and the privacy notice must explain this.
- **Scale path.** Partition `ops` and `utterances` by month once they reach about 50M rows. Snapshot
  `nodes` every 200 ops so a document can be rebuilt quickly.

---

## 14. API specification (FastAPI)

REST handles state changes and a single WebSocket per document streams compiler events, all
versioned under `/v1`. Every call carries a Supabase JWT. Exam calls also carry the signed session
policy in `X-Scribe-Policy`. Every endpoint below is SCRIBE's own; no third-party API is assumed.
**[Proposed]**

### Endpoints

| Method & path | Purpose | Modes |
| --- | --- | --- |
| `POST /v1/documents` | Create a document `{mode, subject?, lang_source, lang_render, exam_session_id?}` | All |
| `GET /v1/documents/{id}?at_seq=` | Materialised AIR at the head or at a past op | All |
| `POST /v1/documents/{id}/utterances` | Submit dictated text `{text, input_layer, input_source, lang, client_seq}` → `202 {utterance_id}` | All |
| `WS /v1/documents/{id}/stream` | Server events: `draft`, `node_updated`, `validation`, `clarify`, `readback`, `policy_notice`; client events: `utterance`, `answer`, `command` | All |
| `POST /v1/speech/sessions` | Short-lived token for L2 audio streaming to the STT gateway | All |
| `POST /v1/documents/{id}/commands` | Natural-language command → `{intent, ops_preview, needs_confirmation, readback}` | All |
| `POST /v1/documents/{id}/ops` | Apply typed ops `{base_seq, ops[]}` → `{applied_seq}` or `409 stale_base` | All |
| `POST /v1/documents/{id}/undo` | Undo the last `count` ops, scoped to the actor | All |
| `GET /v1/documents/{id}/diff` | Layer A vs Layer B, or seq vs seq, with transform classes | All |
| `POST /v1/documents/{id}/proposals/{op_id}:accept` / `:reject` | Accept or reject a T2–T4 proposal | Practice; T2 by policy |
| `POST /v1/documents/{id}/validate` | Re-run checkers on `node_ids?` | All (exam: notation only) |
| `GET /v1/documents/{id}/conflicts` | Open conflicts, each with both locations | Practice |
| `POST /v1/clarifications/{id}/answer` | `{choice}` or `{text}` | All |
| `POST /v1/nodes/{node_id}/speak` | `{level, lang}` → `{text, ssml, audio_url}` | All |
| `POST /v1/documents/{id}/defence` | Next oral-defence question `{difficulty}` | Practice |
| `POST /v1/defence/{turn_id}/answer` | `{utterance_id}` → judgement with evidence | Practice |
| `GET /v1/me/knowledge` | The student's graph, filterable by concept or subject | Practice, opt-in |
| `DELETE /v1/me/knowledge/evidence/{id}` | Delete one evidence item | Practice |
| `GET /v1/me/export` | Everything about the user, as JSON plus files | — |
| `POST /v1/exams` / `POST /v1/exams/{id}/paper` | Create an exam; upload the paper → extraction job | Examiner |
| `PUT /v1/exams/{id}/questions` | Approve the extracted questions | Examiner |
| `POST /v1/exam-sessions/{id}:start` / `:submit` / `:sign-off` | Session lifecycle; `:submit` is student-initiated only | Scribe, assessment |
| `GET /v1/exam-sessions/{id}/report` | Answer script, intent transcript, transformation report | Examiner |
| `POST /v1/documents/{id}/exports` | `{format: pdf, docx, latex, musicxml, midi, brf, html; profile: exam_script, short_answer, long_answer, lab_report, spoken}` | All |

### Example: a voice edit

```json
POST /v1/documents/d_9f/commands
{ "text": "change the denominator to x plus one", "focus_node": "n_eq3" }

200 OK
{ "intent": "edit.replace_subtree",
  "target": { "node": "n_eq3", "path": "t4", "resolved_by": "structural:denominator" },
  "ops_preview": [{ "kind": "replace_subtree", "node": "n_eq3", "path": "t4",
                    "after": { "op": "Add", "args": ["x", 1] }, "transform_class": "T0" }],
  "needs_confirmation": false,
  "readback": "Equation 3: denominator is now x plus 1.",
  "affected": ["n_eq3", "n_graph1"] }
```

### Errors

Errors are returned as RFC 9457 `application/problem+json` with a stable `code`:

| Code | HTTP | Meaning | Client behaviour |
| --- | --- | --- | --- |
| `policy_forbidden` | 403 | Capability not allowed in this mode | Speak "Not available in exam mode" |
| `stale_base` | 409 | `base_seq` is behind the head | Rebase and retry once |
| `ambiguous_reference` | 422 | More than one possible target, with `candidates[]` | Ask "which one?" by voice |
| `unparseable` | 422 | No lowering succeeded | Keep the raw text and mark it amber |
| `checker_timeout` | 200 (in event) | Check exceeded its budget | Show *Unchecked (timeout)* |
| `session_closed` | 423 | Exam window over | Keep the local buffer and notify the examiner |

**Idempotency.** `client_seq` on utterances and `Idempotency-Key` on ops mean that a phone
reconnecting on a weak network never double-writes.

---

## 15. Five prototype demonstration flows

Build the physics demo as the hero. It is the only one that shows all eight innovations in one
3-minute flow. Build the maths demo first, though, because every other demo reuses its parser, its
validator and its edit loop. Every demo includes dictation, structured output, read-back, a voice
edit, undo, a validation verdict and an export.

### Demo 1 — Mathematics: integration by parts

1. **Student says:** "Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. So
   du is dx and v is e to the x. The integral is x e to the x minus the integral of e to the x dx,
   which is x e to the x minus e to the x plus C."
2. **SCRIBE:** builds a derivation with 4 steps, rendered with KaTeX and also available as MathML.
3. **Validation:** differentiating step 4 gives the integrand, so step 4 is **Verified (SymPy)**.
   Each rewrite between steps is checked the same way.
4. **Error variant (practice mode):** the student says "plus e to the x". SCRIBE reports a conflict
   on step 4: "The derivative of this result is x e^x + 2e^x, not x e^x."
5. **Voice edit:** "In the final answer, take e to the x common." The new form e^x(x − 1) is checked
   against the old one, which gives **Verified equivalent**. Then "undo".
6. **Read-back:** "Read step 2 in detail."
7. **Export:** PDF and DOCX, with real Word equations.

### Demo 2 — Physics: block sliding down a rough incline (the hero demo)

1. **Student explains** the setup: the incline angle, gravity, the normal force, kinetic friction,
   and why the block accelerates down the slope.
2. **SCRIBE produces five linked projections:**
    - The written explanation.
    - The equations, ending in a = g(sinθ − μ cosθ).
    - A **free-body diagram** derived from the force claims.
    - A **v–t graph** derived from the equations.
    - A table of variables with their units.
3. **Validation:**
    - Units balance: **Verified**.
    - The FBD vector sum matches ΣF = ma: **Verified**.
    - The graph's slope equals a: **Verified**.
    - The prose agrees with the claims: **Consistent**.
4. **Conflict moment:** the student says "friction acts down the slope". SCRIBE replies: "Sentence
   3 puts friction down the slope, but the block moves down the slope and kinetic friction opposes
   motion. Which do you mean?"
5. **Voice edit with a cascade:** "Add an applied force F up the slope at the centre."
    - The FBD updates.
    - Equation 2 is flagged *stale*: "It doesn't include the new force F." The student dictates the
      fix.
    - The graph re-derives.
6. **Then:** "Make the angle 30 degrees." Only the affected nodes refresh. Then "undo" twice.
7. **Oral defence:** "Why does a larger μ reduce the acceleration?"
8. **Export:** PDF with the diagram's structural description.
9. **Multilingual variant:** the same explanation in Tamil, with output in English and read-back in
   Tamil.

### Demo 3 — Music: Mayamalavagowla, sarali varisai 1

1. **Student says:** "Mayamalavagowla, Adi talam, first speed: Sa Ri Ga Ma Pa Da Ni Sa, then
   descending." They add a short explanation of the raga.
2. **SCRIBE:**
    - A swara grid with anga markers: Adi tala is 8 aksharas, divided 4+2+2.
    - A Western staff projection with S = C, rendered with Verovio: C D♭ E F G A♭ B C.
    - Audio playback, clearly labelled "plain tones, without gamakas".
3. **Validation:** each avartana sums to 8 aksharas: **Verified**. Every swara belongs to the raga:
   **Consistent**.
4. **Voice edit:** "Change the fourth swara to Ma2." SCRIBE warns: "M2 is not in Mayamalavagowla.
   Keep it as an anya swara?" On the staff, "make the fourth note F sharp" maps to the same event,
   so both views stay in sync.
5. **Export:** PDF, MusicXML and MIDI.
6. **Stretch goal [Experimental]:** the student hums the phrase, and a pitch tracker proposes swaras
   for confirmation.

### Demo 4 — Programming: binary search

1. **Student dictates the algorithm** in plain English: low, high, mid, compare, halve.
2. **SCRIBE:** structured pseudocode, a Mermaid flowchart and Python code. All three are compiled to
   control-flow graphs, and the graphs match: **Verified (structure)**.
3. **Behaviour check (practice mode):**
    - Tests run in an in-browser Pyodide sandbox. Tests the student supplies are labelled
      *student*; generated ones are labelled *AI*.
    - If the student said "if mid is less than the target, set high to mid minus one", the tests
      fail, and SCRIBE localises the failure to pseudocode line 6 and code line 9.
4. **Voice edit:** "Change the loop condition to low less than or equal to high." The edit spreads to
   all three views, and the tests re-run.
5. **Export:** PDF with all three views, plus a `.py` file.

### Demo 5 — Academic writing: a long-form history answer

1. **Student dictates 3 minutes** on the impact of the Green Revolution in India, with a
   self-correction: "…in the 1970s, no wait, starting in the late 1960s."
2. **SCRIBE:**
    - Applies the self-correction (T0, because the student said it).
    - Structures the answer into headings, paragraphs and a list of effects.
    - Shows T2 polish as a diff.
3. **Semantic Lock check:**
    - The claim diff shows zero added claims.
    - One sentence was flagged because the polish changed "many farmers" to "most farmers". It was
      reverted.
4. **Format adaptation:** "Make it a 150-word exam answer." SCRIBE lists the claims it would drop,
   and the student approves each cut.
5. **Export:** DOCX, and an *exam script* profile with the transformation report.

### Prototype success criteria

| Metric | Target |
| --- | --- |
| Spoken maths parse accuracy (50 scripted utterances × 10 Indian-English speakers) | At least 95% exact structure after one clarification at most |
| Clarifications that turned out unnecessary (candidates were equivalent) | 0 |
| Silent meaning changes in 100 polished paragraphs, audited by humans | 0 |
| Dictation to first render, median | Under 1.5 s |
| Blind tester completes Demo 1 without sighted help | 5 out of 5 testers |

---

## 16. India-first go-to-market plan

Enter through practice and coursework, sold to institutions rather than families: NGOs, special
schools, inclusive schools and university disability cells. Board-exam use comes afterwards, as a
step SCRIBE earns. The regulatory direction favours this route: the 2025 DEPwD guidelines put
technology ahead of human scribes. But those guidelines are on hold until 31 Dec 2026, and they
envisage devices *supplied by the exam body*.

### The regulatory opening

| Body | Current rule | What it means for SCRIBE |
| --- | --- | --- |
| [DEPwD revised guidelines, 01.08.2025](https://www.staffnews.in/2025/09/revised-comprehensive-guidelines-for-conducting-competitive-written-public-examinations.html) (competitive exams) | Technology first: exam bodies provide "software-enabled laptops/desktops" with **voice recognition software**, screen readers and LaTeX/MathML add-ons. A scribe only if the technology fails. The own-scribe route is called "a significant vulnerability". | SCRIBE can be the software on exam-body machines. **On hold until 31.12.2026** ([OM 25 Jun 2026](https://www.staffnews.in/2026/06/extension-of-abeyance-of-applicability-of-revised-exam-guidelines-for-pwd.html)), and any later extension is unknown. |
| [Supreme Court, Dec 2025](https://theprint.in/judiciary/blind-upsc-candidates-get-a-boost-with-big-supreme-court-order-on-scribes-screen-readers/2798228) | UPSC must deploy screen-reader software and frame protocols with DEPwD and NIEPVD | Court pressure on central exam bodies to adopt technology |
| [CBSE](https://school.careers360.com/boards/cbse/cwsn-benefits-in-cbse) | Scribe or reader, 60 min extra; **computer allowed, without internet** | The board-exam build must run **offline**. Scribe mode only needs transcription and notation, so it can run on-device. |
| [CISCE](https://cisce.org/?p=278859) | Typing on a computer with prior Council approval | The approval route exists, case by case |
| [NIOS](https://www.nios.ac.in/media/documents/PWD/provisionforlwd.pdf) | Computer on request for blindness, low vision, specific learning disability (SLD), cerebral palsy, minimal hand function and autism | The broadest eligibility among the boards checked |
| State boards (Kerala, Maharashtra, Tamil Nadu, Karnataka) | Human scribes, often junior students; the [Kerala SSLC 2023](https://www.onmanorama.com/career-and-campus/top-news/2023/02/28/spl-facilities-for-13858-differently-abled-candidates-taking-sslc-exams.html) exam provided facilities for 13,858 candidates | No computer rules found for Tamil Nadu or Karnataka. Approach them later, with evidence from pilots. |
| [MCC Chennai](https://www.dtnext.in/news/chennai/empowering-tool-mccs-ai-voice-scribe-to-write-exams-for-blind-students) | Its own AI voice scribe is approved for internal assessments | Precedent: autonomous colleges can approve an AI scribe themselves |

The human-scribe system is visibly failing. Students in Ludhiana
[pay up to ₹1,500 per exam](https://www.tribuneindia.com/news/ludhiana/ludhiana-visually-impaired-students-flag-infra-gaps-lack-of-scribes/),
Delhi students [scramble before CBSE exams](https://dnaindia.com/delhi/report-visually-impaired-students-struggle-to-find-scribes-to-write-exams-2588815/amp),
and Bengaluru colleges [apply inconsistent rules](https://www.thenewsminute.com/karnataka/visually-impaired-bengaluru-students-struggle-find-scribes-colleges-play-their-own-rules).

### Who we serve, and the size signals we could verify

We give no market-size figure because none could be sourced. These are the verified counts:

| Segment | Size signal | Buyer |
| --- | --- | --- |
| Children with special needs (CWSN) in secondary and higher secondary school | 3,24,941 + 1,49,022 ([UDISE+ 2024-25](https://educationforallinindia.com/inclusive-education-in-india-analysing-cwsn-enrolment-trends-from-udise-2024-25-data/)); 22,11,226 CWSN across all grades ([UDISE+ 2025-26](https://educationforallinindia.com/the-cwsn-infrastructure-gap-toilets-ramps-and-the-distance-between-enrolment-and-access-in-udise-2025-26/)) | Schools, Samagra Shiksha inclusive-education (IE) budgets, NGOs, CSR |
| Students with disabilities in higher education | 88,816 ([AISHE 2022-23](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/aug/doc_9738_20260830_10073001.pdf)) | University disability cells under the [UGC accessibility guidelines](https://news.careers360.com/ugc-asks-colleges-universities-implement-accessibility-guidelines-facilitate-pwd-students/amp) |
| Competitive-exam candidates with disabilities | Not found | UPSC, SSC, NTA (exam-body devices) |
| Music students | CBSE Hindustani and Carnatic subjects; the [Class XII sample paper](https://cbseacademic.nic.in/web_material/SQP/ClassXII_2026_27/HindustaniVocal-SQP.pdf) asks students to *write the notation* of a Vilambit Khayal. [Gandharva Mahavidyalaya](https://abgmvm.org/about-us) has about 1,200 affiliated institutions. | Schools, music academies |
| Multilingual mainstream students | Not found. Demand for regional-medium engineering is weak ([255 of 1,230 seats filled](https://theprint.in/india/education/cold-start-for-aictes-regional-language-engg-courses-21-seats-filled-no-takers-for-kannada/801619)), so pitch "think in Tamil, write in English", not regional-medium output. | Families (B2C), later |

### Phased entry

1. **Months 0–9: co-design pilots, free.**
    - Partner with 3–5 NGOs and special schools that already teach STEM to blind and
      motor-impaired students: [Vision Empower](https://www.asianscientist.com/?p=135544),
      [Enable India](https://www.deccanherald.com/india/karnataka/bengaluru/enable-india-convenes-national-meet-on-digital-literacy-for-visually-impaired-3894072),
      [Saksham](https://yourstory.com/socialstory/2020/10/empowering-visually-impaired-independent-saksham-trust),
      XRCVC and NAB.
    - Start in English and Tamil, in Tamil Nadu and Karnataka.
    - The output is a consented golden corpus and testimonials.
2. **Months 9–15: paid practice and internal exams.**
    - Sell to inclusive CBSE and NIOS schools, and to autonomous colleges using the MCC model.
    - Universities can use SCRIBE as accreditation evidence
      ([NAAC criterion 7.1.7](https://juit.ac.in/NAAC2022/NAACFILES/uploadedfiles/Criteria%207/7.1.7/7.1.7_Details%20of%20Screen%20Reader%20Software.pdf)
      lists screen-reader software).
3. **Months 15–24: recognition and procurement.**
    - Apply to CBSE, CISCE and NIOS with the offline scribe build and transformation reports.
    - List on GeM, which Samagra ICT purchases go through
      ([PAB minutes](https://dsel.education.gov.in/sites/default/files/4MoM.pdf)).
    - Pilot exam-body devices for when the DEPwD 2025 rules come into force.
4. **Month 24 onwards: B2C multilingual practice and music academies.**

### Channels and funding

- **[Samagra Shiksha IE](https://samagra.education.gov.in/inclusive.html):** ₹3,500 per CWSN per year
  for aids, appliances and assistive devices. That money also funds physical aids, so SCRIBE
  competes for it.
- **[Samagra ICT](https://dsel.education.gov.in/scheme/ict-samagra):** up to ₹6.40 lakh for an ICT
  lab, plus ₹2.40 lakh a year. SCRIBE can ride along with the lab bundles.
- **[ADIP](https://adip.depwd.gov.in/files/ADIP_English.pdf):** gives laptops to visually impaired
  students from Class 10 upwards. The scheme doesn't cover software, so pre-installing SCRIBE is a
  partnership opportunity.
- **CSR:** ₹16,288 cr went to the combined "education, differently abled, livelihood" category in
  FY24 ([CSR Journal](https://thecsrjournal.in/?p=83044)). The disability-only share isn't known.

### Data protection shapes the business model

- Under DPDP Section 9, a child is anyone under 18. Processing their data needs verifiable parental
  consent, and **tracking and behavioural monitoring of children are banned**
  ([Section 9](https://dpdpa.com/dpdpa2023/chapter-2/section9.html)). The children's rule takes
  effect 13/14 May 2027
  ([DSCI brief](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf)).
- Educational institutions are exempt for teaching purposes, but
  [B2C edtech cannot use that exemption](https://www.livelaw.in/articles/dpdp-child-data-rules-demand-edtech-platforms-555317).
  **Selling B2B, with SCRIBE as the institution's processor, is the cleaner model for minors.**
- Rule 11 lets a lawful guardian consent on behalf of a person with a disability who cannot decide
  even with support. Consent flows must support this.
- The knowledge graph may count as "behavioural monitoring". For minors it stays off until counsel
  says otherwise, and when on it holds only evidence the student explicitly asks to keep.

### Open questions to resolve in the first 90 days

- [ ] Does CBSE's "computer without internet" allow a speech-to-text app running locally? Ask the
  CBSE CWSN cell in writing.
- [ ] Is the DEPwD 2025 abeyance extended beyond 31 Dec 2026?
- [ ] Would examiners treat restructuring (headings, lists) as more than transcription? Pilot the
  transformation report with 2 examiners.
- [ ] What does each pilot partner actually pay today for scribes, devices and software?

---

## 17. Revenue model

Institutions pay, and students with disabilities never do. Families pay only for the multilingual
practice tier, which arrives later. Every price below is a **hypothesis for pilots to test**,
anchored to the verified benchmarks in the last column.

| Stream | Who pays | Price hypothesis | Benchmark it must beat or fit |
| --- | --- | --- | --- |
| Accessibility licence, schools | School, Samagra IE budget, NGO or CSR | ₹1,000–2,500 per CWSN seat per year | Must fit inside [₹3,500 per CWSN per year](https://samagra.education.gov.in/inclusive.html), which also pays for physical aids. A human scribe costs students up to [₹1,500 per exam](https://www.tribuneindia.com/news/ludhiana/ludhiana-visually-impaired-students-flag-infra-gaps-lack-of-scribes/). |
| Exam licence | Board, university or exam body | Per candidate-paper, or per offline device per exam season | Cost of recruiting, training and paying human scribes (Kerala pays school scribes [₹100 per paper](https://www.onmanorama.com/career-and-campus/top-news/2023/02/28/spl-facilities-for-13858-differently-abled-candidates-taking-sslc-exams.html)). Our value is reliability and audit, not a lower price. |
| University licence | Disability cell | Annual flat fee, banded by enrolled students with disabilities | Screen-reader purchases cited as NAAC evidence |
| Device bundle | State ICT tenders, ADIP partners | Pre-installed licence with a multi-year support term | GeM ICT bundles with 5-year maintenance |
| SCRIBE Plus (B2C, adults and consenting families) | Student or family | ₹199–299 per month; free tier with a weekly cap | Half of parents in one older survey would pay [₹250+ a month](https://www.digit.in/press-release/general/more-than-89-users-willing-to-pay-for-education-apps-in-india-report-45391.html); [Wispr Flow](https://wisprflow.ai/india) is ₹400 a month (₹200 for students); [PhysicsWallah](https://www.pw.live/iit-jee/exams/pw-jee-gandhi-jayanti-offer-2026) batches cost ₹999–4,999 |
| Music academy plan | Academy | Per teacher seat | No priced comparable found |
| Later: licensing validators and AIR | Publishers, edtech | API usage | Only after the moat assets exist (section 20) |

### Rules for the model

- **Free for students with disabilities who sign up individually.** We fund this from institutional
  revenue and CSR. It is both the mission and the cleanest position under DPDP.
- **Cost ceiling.** LLM and STT spend per seat must stay under 20% of seat revenue. Pilots must
  measure cost per student-hour before any price is fixed.
- **No data monetisation, ever.** No ads, no selling of learner data, and no use of the knowledge
  graph outside the student's own view.

---

## 18. Risk analysis

The biggest risk isn't technical. It is that examining bodies are slow to accept an AI scribe.
Close behind it is the risk that an LLM silently changes a student's meaning. Both are mitigated by
the same asset, a provenance record an examiner can audit.

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Boards don't approve SCRIBE for exams | High | High | Start with practice and internal exams. Cite the MCC precedent and DEPwD's shift to technological aids. Hand regulators the transformation report as evidence. |
| The LLM changes meaning silently | Medium | Critical | Op validator, 100% grounding in exam modes, claim-diff on T2 changes, and a human-audited zero-silent-change metric for every release |
| A "verified" label turns out to be wrong | Low | High | Verdicts say what was checked ("units balance"), never "answer correct". Checker name and version are logged, and verdicts are conservative on timeout. |
| Whisper Flow changes, disappears or adds rewriting | Medium | Medium | Keyboard-agnostic L1 plus our own L2. Layer A records which source delivered the text. |
| Indian-language STT is weak on STEM vocabulary | High | High | Build our own evaluation set, bias toward glossary terms, and read back in the source language. Launch English, Tamil and Hindi only. |
| Practice mode used as a homework solver | Medium | Medium | It checks the student's own work and never generates solutions. T4 additions are proposals, marked AI. |
| Unauthorised use during exams (second device) | Medium | High | Locked device, invigilation and integrity events. SCRIBE replaces handwriting, not invigilation. |
| Children's data and DPDP obligations | High | High | Verifiable parental consent. The knowledge graph is off by default for minors until legal sign-off. No profiling or advertising. Data stays in India. |
| LLM cost per student-hour too high for Indian prices | Medium | High | A deterministic fast path for common spoken maths, small models for parsing, and caching. Target cost set in section 17. |
| Weak connectivity at exam centres, and CBSE's no-internet rule | Medium | High | A fully on-device scribe build for board exams (section 10). An offline buffer in a progressive web app (PWA), an on-device rule parser for common notation, and compile-on-reconnect. The examiner is notified. |
| Scope creep toward "every subject" | High | Medium | A subject launches only when its validator, `speak()` and export are done |
| Carnatic audio sounds wrong without gamakas | High | Low | Label it "plain tones". Co-design with music academies. Gamaka synthesis stays Experimental. |
| An incumbent (Equatio, Microsoft, Google) adds STEM voice | Medium | Medium | Compete on validators, exam provenance and Indian-language depth (section 20) |

---

## 19. Development roadmap

Plan on 24 months before the first examining body accepts SCRIBE. Each phase opens only when the
previous gate's criteria are met, not when its dates arrive. Months are planning estimates.

```mermaid
flowchart TB
  P0["Phase 0 · months 0–3 · Foundations<br/>AIR + op log, Semantic Lock ledger, maths compiler (fast path + LLM), L1 input, read-back<br/>Golden-corpus recording with 2 NGO partners; Demo 1 (maths)"]
  G1{{"Gate 1 · maths parse ≥ 95% exact structure; a blind tester finishes Demo 1 unaided"}}
  P1["Phase 1 · months 3–9 · Practice-mode prototype<br/>Demos 2, 4, 5 and Carnatic basics; consistency engine; Speak-to-Edit; oral defence (beta)<br/>Free practice pilots in 3–5 NGO and special schools, English + Tamil"]
  G2{{"Gate 2 · zero silent meaning changes in audit; 3 partners using it every week"}}
  P2["Phase 2 · months 9–15 · Exam modes<br/>Scribe and assessment modes, examiner console, offline on-device exam build, Hindi<br/>Paid practice plus internal-exam pilots in inclusive CBSE and NIOS schools and one college"]
  G3{{"Gate 3 · 100% grounding under red team; one institution signs off internal-exam use"}}
  P3["Phase 3 · months 15–24 · Recognition and procurement<br/>Chemistry, L2 in-app speech, opt-in knowledge graph (B2B), Bhatkhande notation<br/>Applications to CBSE, CISCE and NIOS; GeM listing; exam-body device pilots"]
  G4{{"Gate 4 · one examining body accepts SCRIBE for its exams"}}
  P4["Phase 4 · month 24 onward · Expand<br/>Biology and geography templates, more languages, humming input, B2C multilingual plan<br/>Exam-body supply once the DEPwD technology-first rules are in force"]
  P0 --> G1 --> P1 --> G2 --> P2 --> G3 --> P3 --> G4 --> P4
```

The first three gates test quality and trust inside our own pilots. Only gate 4 depends on an
outside regulator, so it gets the longest lead time.

### Team for phases 0–1

| Role | Count | Why it can't wait |
| --- | --- | --- |
| Full-stack (React, FastAPI) | 2 | AIR, op log and renderers |
| ML / NLP engineer | 1 | Parsers, evaluation harness, Indic STT evaluation |
| Symbolic / validation engineer | 1 | SymPy, units, checker registry |
| Accessibility lead (screen-reader user preferred) | 1 | Co-design and the release gate |
| Subject and curriculum specialist | 1 (part-time per subject) | Ontology, glossaries, misconception library |
| Partnerships (NGO and board relations) | 1 | Pilots and the approval path |

---

## 20. Long-term defensibility

The feature list can be copied, and the LLM parsing can be copied. What compounds is three things
together: trust from examining bodies, a consented dataset of spoken STEM in Indian languages, and a
library of validators mapped to the Indian curriculum. None of these is a single feature, and each
takes years to build.

| Asset | Hard to copy? | Why | Years for a strong team |
| --- | --- | --- | --- |
| Exam approvals and the audit track record | **Very hard** | Needs regulatory relationships, pilot history and an incident-free record. It is earned one board at a time. | 3–5 |
| Multilingual spoken-STEM dataset, including clarification outcomes | **Hard** | Needs consented recordings from disabled and multilingual students. Every clarification answer is a labelled ambiguity example. | 2–4 |
| Validator library + curriculum ontology + bilingual glossaries | **Hard** | The labour is subject expertise per board, class and language, not code | 2–3 |
| Accessibility and examiner-workflow expertise | Medium–hard | Comes from co-design with blind and motor-impaired students, NGOs and invigilators | 2–3 |
| Cross-representation consistency engine | Medium | The design can be copied once it is seen. The checker coverage behind it can't be copied quickly. | 1–2 |
| AIR + op-log architecture | Medium | Known patterns. It matters as a speed advantage: new subjects plug in cheaply. | 1–1.5 |
| Personal knowledge graph | **Deliberately not a lock-in** | It is user-owned and exportable. Its value is the trust it creates, not the switching cost. | — |
| Voice typing, LaTeX rendering, AI diagrams, explanations | Easy | Commodities: build on them, never compete on them | <0.5 |

### The flywheel

More students lead to more consented clarifications and corrections. Those make the parser better,
so SCRIBE interrupts less and gets more accurate. Accuracy and audit history make boards more
willing to approve it, approval brings more institutions, and more institutions bring more students.

### What not to claim

Don't claim that no one can replicate SCRIBE. A well-funded incumbent could match the product
surface in about 18 months. They would still lack the approvals, the data and the curriculum
validators, and those are where to invest first.

---

## 21. Sources

Research was carried out on 2026-11-28. The tables also cite pages inline; facts marked
*(unverified)* came from search snippets or third parties.

**Competitors**

- [Whisper Flow, App Store India](https://apps.apple.com/in/app/whisper-flow-ai-voice-keyboard/id6762070326) · [whisperflow.org](https://whisperflow.org)
- [Wispr Flow India](https://wisprflow.ai/india) · [Wispr Flow pricing](https://wisprflow.ai/pricing) · [Wispr Flow API docs](https://api-docs.wisprflow.ai)
- [Microsoft Word Dictate](https://support.microsoft.com/en-us/office/dictate-your-documents-in-word-3876e05f-3fcc-418f-b8ab-db7ce0d11d3c) · [Math dictation in Office](https://devblogs.microsoft.com/math-in-office/math-dictation/)
- [Google Docs voice typing](https://support.google.com/docs/answer/4492226) · [Gboard Rambler](https://support.google.com/gboard/answer/17468539)
- [Dragon Professional](https://dragon.nuance.com/dragon-professional) · [Equatio](https://www.everway.com/en-gb/products/equatio) · [Mathpix pricing](https://mathpix.com/pricing)
- [Phoenix paper, arXiv 2508.07576](https://arxiv.org/html/2508.07576v1) · [Assistivity](https://assistivity.org)
- [Notability FAQ](https://intercom.help/notability/en-us/articles/16300172-notability-subscription-faq) · [Goodnotes pricing](https://goodnotes.com/pricing)
- [MCC Voice Chat Scribe](https://www.dtnext.in/news/chennai/empowering-tool-mccs-ai-voice-scribe-to-write-exams-for-blind-students) · [Everway exam tools](https://www.everway.com/en-gb/education/exams/)
- [Napkin](https://www.napkin.ai/pricing) · [Eraser](https://www.eraser.io/pricing) · [Mermaid Chart](https://mermaid.ai/pricing) · [BioRender](https://www.biorender.com/pricing) · [MuseScore accessibility](https://handbook.musescore.org/navigation/accessibility) · [MathCAT](https://daisy.github.io/MathCAT)

**Technology**

- [SymPy parsing](https://docs.sympy.org/latest/modules/parsing.html) · [SymPy gotchas (equivalence)](https://docs.sympy.org/latest/tutorials/intro-tutorial/gotchas.html) · [SymPy integrals](https://docs.sympy.org/latest/modules/integrals/integrals.html) · [SymPy units](https://docs.sympy.org/latest/modules/physics/units/index.html)
- [KaTeX options](https://katex.org/docs/options) · [MathJax 4 accessibility](https://docs.mathjax.org/en/v4.1/basic/accessibility.html) · [Speech Rule Engine locales](https://github.com/Speech-Rule-Engine/speech-rule-engine/tree/main/mathmaps) · [NVDA 2026.1 MathCAT](https://www.nvaccess.org/?p=32763)
- [Speech-to-LaTeX, arXiv 2508.03542](https://arxiv.org/html/2508.03542v1) · [MathBridge, arXiv 2408.07081](https://arxiv.org/pdf/2408.07081)
- [RDKit](https://rdkit.org/docs/GettingStartedInPython.html) · [OPSIN](https://opsin.ch.cam.ac.uk/information.html) · [Ketcher](https://lifescience.opensource.epam.com/ketcher/)
- [MusicXML 4.0](https://www.w3.org/2021/06/musicxml40) · [Verovio](https://raw.githubusercontent.com/rism-digital/verovio/develop/README.md) · [iSargam encoding](https://link.springer.com/article/10.1186/s13636-016-0083-z) · [compIAM](https://github.com/mtg/compiam) · [basic-pitch](https://github.com/spotify/basic-pitch)
- [IndicConformer](https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual) · [Vistaar / IndicWhisper](https://arxiv.org/pdf/2305.15386) · [Sarvam STT](https://docs.sarvam.ai/api-reference-docs/speech-to-text/apis/overview) · [Bhashini APIs](https://bhashini.gitbook.io/bhashini-apis) · [Google Chirp 3](https://docs.cloud.google.com/speech-to-text/docs/models/chirp-3)
- [Pandoc manual](https://pandoc.org/MANUAL.html) · [Document AI languages](https://docs.cloud.google.com/document-ai/docs/languages) · [ProseMirror unique IDs](https://discuss.prosemirror.net/t/unique-block-ids-avoiding-duplicates/6188) · [Lexical keys](https://lexical.dev/docs/concepts/key-management)
- [Claude structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) · [CircuitJS1](https://github.com/pfalstad/circuitjs1) · [EEcircuit](https://github.com/eelab-dev/EEcircuit)

**India policy, market and data protection**

- [DEPwD revised guidelines 2025](https://www.staffnews.in/2025/09/revised-comprehensive-guidelines-for-conducting-competitive-written-public-examinations.html) · [Abeyance to 31.12.2026](https://www.staffnews.in/2026/06/extension-of-abeyance-of-applicability-of-revised-exam-guidelines-for-pwd.html) · [Scribe-pool reform](https://news.careers360.com/centre-tightens-scribe-rules-for-pwd-candidates-upsc-ssc-nta-to-create-own-scribe-pools-within-two-years) · [2022 OM](https://www.gconnect.in/orders-in-brief/conduct-rules/guidelines-written-examination-persons-specified-disabilities.html)
- [Supreme Court on screen readers](https://theprint.in/judiciary/blind-upsc-candidates-get-a-boost-with-big-supreme-court-order-on-scribes-screen-readers/2798228) · [CBSE CWSN](https://school.careers360.com/boards/cbse/cwsn-benefits-in-cbse) · [CISCE](https://cisce.org/?p=278859) · [NIOS](https://www.nios.ac.in/media/documents/PWD/provisionforlwd.pdf)
- [UDISE+ 2024-25 CWSN](https://educationforallinindia.com/inclusive-education-in-india-analysing-cwsn-enrolment-trends-from-udise-2024-25-data/) · [UDISE+ 2025-26 CWSN](https://educationforallinindia.com/the-cwsn-infrastructure-gap-toilets-ramps-and-the-distance-between-enrolment-and-access-in-udise-2025-26/) · [AISHE PwBD](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/aug/doc_9738_20260830_10073001.pdf) · [Census 2011 disability](https://www.mospi.gov.in/sites/default/files/publication_reports/Disabled_persons_in_India_2016.pdf?download=1)
- [Samagra Shiksha IE](https://samagra.education.gov.in/inclusive.html) · [Samagra ICT](https://dsel.education.gov.in/scheme/ict-samagra) · [ADIP](https://adip.depwd.gov.in/files/ADIP_English.pdf) · [CSR FY24](https://thecsrjournal.in/?p=83044)
- [DPDP Rules 2025 (PIB)](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf) · [DPDP Section 9](https://dpdpa.com/dpdpa2023/chapter-2/section9.html) · [Rule 10](https://dpdpa.com/dpdparules/rule10.html) · [Edtech and child data](https://www.livelaw.in/articles/dpdp-child-data-rules-demand-edtech-platforms-555317)
- [CBSE Hindustani Vocal sample paper](https://cbseacademic.nic.in/web_material/SQP/ClassXII_2026_27/HindustaniVocal-SQP.pdf) · [Gandharva Mahavidyalaya](https://abgmvm.org/about-us) · [AICTE regional-language uptake](https://theprint.in/india/education/cold-start-for-aictes-regional-language-engg-courses-21-seats-filled-no-takers-for-kannada/801619)

