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

