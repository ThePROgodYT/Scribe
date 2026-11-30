# SCRIBE 3.0 — prototype

The academic knowledge compiler: a student explains something in words, and SCRIBE turns it into
structured, checkable academic work, while the student stays the author of every object.
Specs: [docs/build-spec.md](docs/build-spec.md) (wins on conflicts) and [docs/blueprint.md](docs/blueprint.md).

## Run the demo

```bash
cd web
npm install
npm run dev        # → http://localhost:5173
```

Pick **Physics: rough incline** (the hero demo), **Maths: integration by parts** or **Writing: Green Revolution**, and press **Play next
step** (or Alt+Enter) to present it live.
Everything runs in the browser, offline. No API key is needed. The optional export service (see "Exam flow and exports (M9)" below) is needed only for Word and PDF files.

## Physics hero demo: 3-minute script

Press **Play next step** for each line (16 steps).

1. *Dictate* (0:00). Six plain sentences become five linked projections: numbered prose, equations ending
   a = g(sin θ − μ cos θ), a free-body diagram derived from the force claims, a v–t graph derived from the
   equation, and a variables + units table.
2. *check my answer*. Units, diagram vs ΣF = ma, and graph slope are Verified. Prose vs claims is only Consistent.
3. *read the free-body diagram*. The description comes from the same scene graph as the picture.
4. *Conflict* (0:45). Sentence 3 now puts friction down the slope. SCRIBE names both sentences and asks "Which do
   you mean?" The diagram draws what the student said; nothing is corrected.
5. The student decides: "Friction acts up the slope." Sentence 3 is kept and marked as restated.
6. *Cascade* (1:15). "Add an applied force F up the slope at the centre." The diagram updates. The equations are
   flagged: "equation 3 doesn't include the new force F".
7. The student dictates the corrected equation, with values for F and m. Verified again.
8. "Make the angle 30 degrees." Only the graph and the table refresh, and the read-back says so.
9. *undo* restores the angle, the graph and the table.
10. *Oral defence* (2:00, Experimental, practice only): "Why does a larger μ reduce the acceleration?"
11. The student answers. Feedback quotes their words and lists present and missing points. There is no score.
12. *Tamil variant* (2:25). Tamil in, English out. The glossary is marked "needs teacher review".
13. "read back in Tamil".
14. *Scribe mode* (2:45). The friction-down version again: no conflict, no hint, no computed graph.
15. Oral defence is refused.
16. Back to practice mode.

## Test

```bash
make test          # web (vitest) and backend (pytest)
make sql-test      # optional: the Supabase migration on in-process Postgres (PGlite)
```

## Status

| Milestone | State |
| --- | --- |
| M1 Core maths compiler (lexicon EN/IN-EN/Tamil/Hindi, N-best Pratt parser, materiality, LaTeX/speech, CAS) | Built and tested |
| M2 AIR store (ops + inverses, undo/redo, hash-chained ledger and op log, policy, grounding, dependency DAG) | Built and tested |
| M3 Speak-to-Edit (read ×3 levels, read what changed, go to / next / previous, voice edits, undo and redo of the last N, "it"/"that", status, check/explain in practice only, spoken confirmation before deleting more than one object, questions with candidates when a reference is unclear) | Built and tested in every demo subject and mode: a matrix of 33 command classes × 5 subjects × 3 modes (`web/src/demos/speakToEdit.test.ts`), plus the opt-in signed-sitting run on a real server. **Limits:** the grammar is fixed patterns, not a language model. Voice edits address what each subject defines (part of an expression, a claim, a swara, a line, a phrase): "change it to …" is not understood, and is kept and refused. There is no sentence-by-sentence or line-by-line cursor. In the writing demo "delete it" names the block and asks you to say it, so that the deletion can be replayed. "Take X common" is practice only, because an exam edit must be replayable from your words. Not built: "compare with what I said", delete ranges outside writing, moving objects by voice, and a classifier that would spot a command dictated without the toggle or "Scribe," |
| M4 Demo 1 Maths | Built, with a UI click-through test |
| M5 Demo 2 Physics hero demo | Built, with a UI click-through test and a run in headless Edge |
| M6 Demo 3 Music (swara grid, Western staff with Sa = C, WebAudio plain tones, meter Verified, raga Consistent, anya-swara warning, MusicXML + MIDI export) | Built, with engine, export and UI click-through tests. Exporters are hand-written and not yet opened in a notation app; one raga and one tala only; gamakas not modelled |
| M7 Demo 4 Code (binary search in plain English: one IR, pseudocode + Python + flowchart views, CFG comparison, in-browser interpreter, student/AI tests, Ochiai localisation, voice edits, .py and HTML export) | Built, with engine, grounding, mutation, CPython-comparison and UI click-through tests (all three modes). The interpreter runs a Python subset, not CPython; fault localisation is a heuristic |
| M8 Demo 5 Writing (self-correction, headings/paragraphs/list from your words, simulated polish with a claim-diff meaning lock, held T3 changes, a 150-word cut plan you approve cut by cut, Markdown + HTML export) | Built, with parser golden and false-positive tests, a 50-pair claim-diff mutation table (each pair both ways), random (fuzz) checks, grounding-forgery tests in both exam modes a UI click-through in all three modes and a run of the whole demo script in headless Edge (practice and scribe). Polish is a **simulator with fixed rules, not an AI model**; the claim diff is a word-level heuristic |
| M9 Exam flow + exports (examiner console stub, candidate view, session clock with compensatory time, locked exam sessions, integrity events, hash-chained answer bundle and verifier, answer script / transcript / report, LaTeX, HTML, Markdown and AIR JSON in the browser, DOCX and PDF through the export service, scripted exam demo) | Built and tested: 1171 vitest tests and 147 pytest tests, plus a run in headless Edge (all 5 demos in all 3 modes with their full scripts, the whole exam script, 90 real exports opened and checked, with real Word equations and figures in DOCX and PDF). The QR code on the answer script is **not** built |
| Backend: export service (FastAPI + Pandoc + Typst: DOCX with real equations, PDF) | Built and tested (see `backend/README.md`) |
| M10 Backend trust layer (SQLite behind a repository with append-only and exam-guard triggers, Python ports of the hash chains, policy and exam clock checked against shared vectors, Ed25519 policy tokens, SymPy checks in killable workers, signed record) | Built and tested; used by the exam pages since M11 part A (signed sittings). The server checks citations, not full grounding (see `backend/README.md`) |
| M11 part A: signed sittings (the exam pages on the M10 backend: choice at creation, per-question outbox with verified answers, server-first examiner actions and submission, signed record checked in the browser and compared with the local copy). The unsigned offline path is the default and unchanged | Built and tested: unit tests against a stand-in server, UI click-throughs, an opt-in end-to-end test on a real server (five subjects, both exam modes) and one run in headless Edge |
| M11 part B: offline app shell (service worker, precache) | Built and tested; see "Offline use" below |
| M11 part C: Speak-to-Edit audit | Done; see M3 |
| M11 part D: "Ask Claude to read this" (optional, **Experimental**: maths, practice mode, only on request) | Built; tested with a stand-in for Claude (backend and page) and, below the installed SDK, a stand-in transport. **Never run against the real API**: there is no key on the machine it was built on, so whether the request is accepted and whether the readings are any good is not known |
| Supabase migration (`supabase/migrations/001_init.sql`) | Written; tested on in-process Postgres 17.5 (PGlite) with a stand-in auth schema; never applied to a real Supabase |

### What is real vs stubbed right now

- **Real:** parsing, ambiguity questions, the CAS checks behind every "Verified", ops, undo, both hash chains,
  mode enforcement (T3/T4 refused and content feedback hidden in scribe/assessment), browser TTS read-back. Physics:
  rule-based claim extraction, derived diagram, graph and table, the M/L/T dimension checker and the ΣF = ma check.
- **Stand-in:** the in-app microphone (L2) uses the browser's Web Speech API. Physics understands a fixed set of
  sentence patterns for one block on one slope; anything else is kept as typed, amber. Oral defence is keyword rules.
  Tamil uses sentence templates and an unreviewed glossary.
- **Code (M7), real:** English-to-IR rule parser, three renderers (own SVG flowchart), three independent text/scene
  parsers and a CFG comparison, an interpreter, Ochiai ranking, voice edits with undo. **Stand-in:** the interpreter is
  not CPython and not Pyodide (Pyodide is not bundled so the app works offline); the English parser understands a
  fixed grammar for small imperative algorithms; "AI tests" are fixed lists with expected answers from a linear
  search (nothing calls a model); the print page is HTML, not PDF.
- **Writing (M8), real:** the structuring and self-correction parser, the claim diff, the exact word count, the cut-plan rule,
  ops/undo/grounding for the answer, Markdown and HTML export. **Stand-in:** the polisher. There is no API key and no model.
  "Simulated polish (fixed rules, no AI model)" is a handful of string rules (fillers, doubled function words, a/an, a few
  agreement and spelling fixes, capital letter and full stop) plus ONE deliberately unsafe rule ("many farmers" -> "most farmers")
  that exists so the meaning lock can be seen working. It says so everywhere it shows up.
- **Backend (M10), real:** server-fixed modes, signed and revocable policy tokens checked on every exam call, separate examiner and candidate
  authority, server-held clock, append-only storage refused by the database itself, SymPy verdicts with a hard 2 s budget, a signed record the
  TypeScript verifier accepts. **Not established by the server:** that an answer is what the words compile to (the compiler runs only in the
  client), or that the ledger holds what was really said. **Stand-in:** the examiner is whoever holds `SCRIBE_EXAMINER_SECRET`.
- **Signed sittings (M11 part A), real:** see "Signed sittings" below. **Not built:** coming back to a signed sitting after the page is closed.
- **Claude parse path (M11 part D), real:** the question before sending, the refusals, the tree checks on both sides, the T4 ops, undo, withholding in exam modes.
  **Not run:** the real API. See "Ask Claude to read this" below.
- **Not built yet:** the SymPy checks called from the page, examiner accounts, and a QR code on the answer script (see M9 below).

### What grounding guarantees in scribe and assessment modes

Every op group is applied to a working copy. Each touched node, and each node downstream of it, is then recomputed
from the Layer A entries it cites and compared field by field. A mismatch, a bad span or a node type with no
registered rule rolls the whole group back. The T0/T1 label and the citation are never taken on trust.

Layer A holds every input exactly as received: the prefix "Scribe,", case, spaces and punctuation included. A command or an answer is read
from its entry without the prefix and the space around it (`entryBody`, `web/src/core/edit.ts`); the entry's kind decides how it is replayed,
never the prefix, and a dictation is never stripped. Records made before the prefix was kept still verify.

- **Maths:** recompiled from the cited dictation, then the cited clarification answers and voice edits are replayed.
- **Physics:** the whole document is replayed from the cited dictations and commands.
- **Derived in exam modes:** the diagram has only arrows whose direction was stated. The table has only stated symbols,
  values and units. No graph, computed value, dimension or modelling assumption is produced.
- **Mode switch:** physics is recompiled under the new rules. Other content that cannot be reproduced is withheld, and
  undo does not cross the switch.

It does **not** guarantee:

- that the ledger holds what was really said. The client is trusted to append to it and to hold the mode, until the
  page uses a signed sitting (M11). Hashes detect edits to a log, not a client that rebuilds the whole log;
- that the parser understood correctly. It shows the content follows deterministically from the words;
- that a voice edit on "it" targeted the right object (explicit names are checked);
- op labels, node ids and ordering, which are audit or layout data. Labels are hashed but not grounded.

Code (M7): every node type has a rule that replays the cited dictations and commands (title, inputs, steps, student
tests, voice edits, unread sentences) and recomputes the algorithm; the three views are recomputed from it. A forged
view, an extra step, an AI test smuggled into the student tests, a wrong flag or an unregistered node type is refused.
AI tests are not nodes and not part of any payload, so they can never be an answer (T4) in the first place.

Registered notation in the code demo (not literally spoken): the function header (`def name(inputs):` / `FUNCTION`)
with a snake_case name made from the title (default `algorithm`, no inputs, when none is said); indentation, colons,
`elif`/`else:`, THEN/DO/ELSE, `pass` for an empty block; `←` ≤ ≥ ≠ in the pseudocode and `==` in Python; `floor(a / b)`
for floor division; the Start and End boxes; `len(x)` for "length of x"; `items[i]` for "the item at i" (the list is the
first input) and for "the middle item" (`items[mid]`); "till" means while and "until" means while not; "increase x by
n" means `x = x + n`; "not found" in a student test means -1; variable names are lower-cased. "mid" said bare is always
the variable mid, never the item at mid. "low plus high divided by two" is ambiguous (only high divided, or the whole
sum), so it is NOT guessed: the sentence is kept as unread words with both wordings offered ("low plus the quantity high
divided by two" = `low + high / 2`; "low plus high, the whole divided by two" or "floor of low plus high by two" =
 the whole sum). "by two" reads like "divided by two". "a and b or c" with no brackets is kept unread the same way
("open bracket a and b close bracket or c" reads). "the item at mid plus one" is `items[mid] + 1`; "length of items minus
one" is `len(items) - 1`. A title is accepted only when it is clearly one: a known name (binary search, linear search,
sequential search, bubble/selection/insertion/merge/quick sort, greatest common divisor, factorial, fibonacci) or an
explicit form ("title X", "algorithm for X", "write a function called X", "X algorithm/function/program"); "Sort the list
first." is an unread step, not a function name. A sentence understood only in part is kept as unread words WHOLE, never a read step plus a
leftover or a detached guard. With sentence ends in the dictation, a step ends at one (or at "otherwise", "after the loop",
"then"/"and then" + a step, or a comma + another step); anything else left over, including a name-and-"is" step or an
"if/while" with no separator, makes the whole sentence unread. A postfix "if", "when" or "unless" that ends its sentence and
reads ("Return zero if low is greater than high.") is read as the guarded step `if c: step`; "while", "until", "only if",
"except when", "but not", "without" and unreadable conditions keep the sentence unread. With NO sentence ends at all, a step
word starts the next step, except that an "if/while" counts only when it starts a whole step with a body, a return followed by
"if" is guarded, and any hedge (unless, not, never, but, maybe, ...) or junk takes the rest of the dictation / the next step with
it: swallowing too much is preferred to an unguarded or unspoken step. "do" and "then" are loop/if keywords only when a step
follows ("do not set x" keeps its "do"). A failed if/while header takes its body with it; a loop whose header reads keeps an
unreadable body step raw inside the loop. A stray "after the loop" is kept alone.
A loop ends at "after the loop", "end while" or the end of the dictation. An if or otherwise takes one step, or several
joined by "and then". "after line N" puts a step after that whole statement (after a loop line: after the loop).

Some output is registered notation and not literally spoken: f and N for friction and the normal force, "Weight" for
gravity, sentence numbers, "restated in" notes, the side a perpendicular arrow points to, where arrows start, and the
integral that "the integral is …" refers to. So "every output is checked against the words" is accurate;
"every token was spoken" is not.

The op log is never cleared: starting a new document is logged as deletes. Its hash covers every recorded field.

Writing (M8): the answer is blocks (heading, paragraph, list); every sentence has a stable id, its own Layer A span and its own
transform class. ONE pure replay function rebuilds the whole answer from the dictations and voice edits a node cites, and every
block type has a rule that compares the node with that replay. A forged heading, an extra or altered sentence, a wrong list
number, an AI-touched flag, a T2 source class, a citation of words never said, a proposal or a cut plan smuggled in as T0 and an
unregistered node type are all refused (tested in both exam modes). Polish, approve and cut ops are T2/T3 AI-proposal or student
ops, which the op validator refuses in scribe and assessment. Changing into an exam mode recompiles the answer from the student's
own words: simulated polish, approved changes, cuts, held changes and the cut plan are removed and do not come back when you switch
back. Registered notation in the writing demo (not literally spoken): the words "heading:" / "new heading" and "new paragraph" are
removed, the list enumerators "First," "Second," ... become 1. 2. ... and a list item starts with a capital letter. Every other
word is the student's. This is checked by a property test (300 random dictations) and a fuzz test (2000 random sentences with
random repair markers: output words + struck words + marker words = dictated words, every time).

### Writing demo (M8): what is checked, and what is not

- **Facts are never checked.** Content is "Not checked", with the sentence "SCRIBE does not check historical facts." "Check my
  answer" reports structure, an exact word count, the claim-diff counts and what is waiting for you, and says the same.
- **Self-correction (T0, all modes).** Only explicit markers: "no wait", "no sorry", "scratch that", and, only with a comma next
  to them, "correction," and "I mean". The words replaced are found by one of three rules, inside the same sentence: a date for a
  date ("in the 1970s" -> "in the late 1960s", also "... starting in the late 1960s"), a quantity for a quantity (the same
  qualifier and unit, "about 40 percent" -> "about 60 percent"), or the same preposition when it occurs once and the phrase is
  short and has no clause words ("from Mexico" -> "from the Philippines"). Anything else keeps every word as typed, amber, in the
  review queue, and says it did not guess. A date is never replaced by a place or the other way round, a marker straight after
  "with/had/was/the/a/..." is treated as prose ("there was no wait for seeds"), a marker at the start of a sentence never reaches
  back into the previous one, a marker inside quotation marks or brackets of any style (or a struck span that would contain one) is
  never applied, and "by this I mean that" is never touched. The struck words stay in the provenance with their Layer
  A characters.
- **Simulated polish (practice only).** Each step is judged by the claim diff. T2 steps are applied, shown as a diff (del/ins plus
  the words "removed"/"added", and a one-line summary) and are undoable, with "Restore original" per sentence. The first step that
  is T3 is held, with a reason naming both wordings ("'Many' became 'Most': a stronger quantity claim."). Approving is a student
  op classed T3 and is refused in exam modes.
- **Claim diff.** An independent module over (before, after) only. T2 only if every changed token is in a closed list: fillers
  (um, uh, er, hmm), a doubled function word (the the; not "had had" or "that that"), a/an, is/are-type agreement only when the
  subject is clearly singular or plural and unchanged and the new verb agrees (they/we/you, he/she/it, a regular plural noun, "there"
  + many/several...; never "sheep was", "data were", "the number of farmers were" or "if it were"), a listed spelling fix, a capital
  letter on the first word of the sentence or a bare "i" (any other capital change, such as "The Union" to "the union", is T3), a final full stop, a comma after a sentence-opening linking word. Everything
  else (quantifier, hedge or modal, negation, number or date, comparison, causal or logical word, name, tense, word order, "very",
  "like", "kind of", "a few"/"few", any other comma or punctuation, any word not listed) is T3. The result is at most Consistent.
  The "added/dropped claims" counts are by sentence and are a heuristic, labelled so.
- **150-word answer (practice only).** Extractive: whole sentences and list items only, nothing rewritten, ranked by how few key
  facts they carry (numbers, capitalised names, comparisons and causes). Headings, list lead-ins and kept sentences are never
  proposed. It quotes each claim it would drop, warns when the next sentence would start with This/They/It/However..., mentions a
  heading or a list lead-in left thin, and asks (does not act) when a lead-in says "three effects" and fewer would remain. You
  approve or keep each cut, one at a time (no approve-all); each is undoable; a stale cut (the sentence was edited since) is
  refused. The word count is exact and is the only thing marked Verified; "limit not met" is a Conflict. Planning again protects
  the sentences you kept.
- **Voice edits (all modes, replayable).** "change X to Y in sentence N / paragraph N / heading N / item N", delete (several at
  once needs a spoken yes), "restore the original of sentence N", read sentence / paragraph / heading / item / the list / what
  changed, undo and redo. X twice in the scope is asked about (ambiguous_reference) and nothing changes; a missing sentence or word
  is an error.
- **Exports.** Markdown and HTML of the answer only (no held changes, diffs, plan or checks), escaped for the format. The Export
  panel (M9) adds LaTeX, AIR JSON, Word and PDF for this and every other demo.

#### Known weaknesses (writing)

- The self-correction rules are narrow on purpose. A correction that is not a date, a quantity or a short same-preposition phrase
  ("the farmers, no wait, the landowners") is kept as typed and flagged: safe, but the student has to edit it. Spelled-out years
  are only partly understood ("nineteen sixty seven" works; other spoken forms may not).
- Headings and "new paragraph" are recognised only at the start of a sentence, and a list needs the commas that dictation tools
  usually add ("First," not "first"). With no punctuation at all, sentence boundaries cannot be found: the chunk is one sentence,
  so no list is made and only one correction can be placed.
- The claim diff is a closed word list, not understanding. It fails closed (unknown means T3), so it holds back harmless
  rewrites, but it can still be wrong on a listed edit (an "is" to "are" that really changes what is said). Agreement edits are
  accepted only for the few subjects it can read; everything else is held, so it is conservative about harmless is/are fixes.
- A "claim" is a sentence in the counts, and the counts cover AI-touched text only.
- The cut ranking is a rule of thumb ("fewest numbers, names and comparisons first"); it can propose a sentence you consider
  important. That is why every cut is yours to decide and why the rule is shown.
- Numbered voice edits ("delete sentence 2") name whatever sentence 2 is when you say them. When the answer is rebuilt for an exam
  mode, each such edit is replayed only if it hits exactly the same sentences (matched by where their words came from in Layer A)
  as when you made it. If it does not (you approved cuts first, say), it is skipped: nothing else is deleted or changed, every
  dictated word stays, and the skip is shown (a "Not replayed" note in the answer tools, a spoken message when you switch, and
  "what was skipped"). The skipped edit is not marked amber on the sentence, because the exam-mode grounding rules compare each
  block with a replay of the cited words alone and a skip is not in those words. Say the edit again in the exam mode if you still want it.
  Sentence numbers count paragraph sentences and list lead-ins, not headings or list items (those have their own numbers).
- Switching to an exam mode drops everything that was not your own words, including approved changes and cuts, and does not
  restore it on the way back. Undo does not cross a mode switch. A voice edit that only made sense on polished text (it names
  words the polish had added) cannot be replayed and is skipped silently when the answer is rebuilt for the exam mode.
- A block removed behind the module's back (a direct store delete) is not refused at that moment; the remaining blocks are then
  withheld because the answer no longer matches the words, but nothing stops the delete itself.
- The word count in the toolbar is shown in every mode (it is an exact count, not feedback on content). Ledger trust is as
  everywhere else: the client is trusted to hold the real words in an unsigned sitting; in a signed sitting (M11) the server holds its own copy of the words it was sent.

### Code demo (M7): what is checked, and what is not

- **Structure (Verified):** each view is read back from its own text (Python text through a Python-subset parser,
  pseudocode text through its own parser, the flowchart from its boxes and arrows) into a control-flow graph and
  compared, labels included. Verified means the three views agree. It does not say the algorithm is right.
- **Behaviour (Consistent at most):** the Python text is run on your tests (labelled student) and on 26 AI tests
  whose expected answers come from a linear search. All passing: Consistent. A failing test: Conflict with input,
  expected and got. A provably endless loop (the same machine state at a loop head) fails; hitting the step limit
  (20 000) or the 2 s budget is Unchecked, never a pass or fail. Integers beyond 2^53 are Unchecked.
- **Localisation:** Ochiai over the statements passing and failing runs executed; ties are broken by branch coverage,
  where the failing runs stopped, then program order. It is a heuristic ("most suspicious"). It cannot point at a step
  that is missing; a missing `low = 0` is reported as an error and never inserted.
- **Scribe and assessment:** no test runs, nothing is localised or hinted, "run the tests" returns policy_forbidden.

#### Checking the interpreter against CPython

One-off, outside the repo, with Python 3.12.10: 20 generated algorithm variants (correct, buggy, missing step, float
index, endless loop, wrong arity, ...) x 27 inputs = 540 runs, and 65 expression/statement snippets. Outcomes and error
messages matched CPython in all 540 runs and in 64 of 65 snippets (the 65th is the documented >2^53 limit). The recorded
CPython results are in `web/src/demos/codeCpythonTable.ts` and replayed by `code.test.ts`. The comparison found two
real defects, since fixed (a body of only unread words exported invalid Python; `list + int` had the wrong message).
It is a sample, not a proof of equivalence.

#### Known weaknesses (code)

- Editing a view directly (not through the algorithm) re-validates that view only; the algorithm node's structure
  check refreshes on the next edit or mode switch.
- The English grammar is small. Anything outside it is kept as an amber unread step and stops the tests.
- Scope is read by fixed rule, not asked, in two places. "If low is zero, set high to one, set low to two" guards only the
  first step. With no punctuation, "set high to two if low is three return low" attaches the if to the step after it.
  The views show which reading was used; "and then" or full stops make it explicit.
- A word that is a legal variable name ("return sideways") is read as a variable; only a test run would expose it.
- "Otherwise" after a postfix if ("return zero if ... . Otherwise ...") is kept unread.
- Flowchart layout handles structured control flow (if, elif, else, while); it has been checked by eye on binary
  search and a nested example, not on every shape.
- The HTML print page has not been opened in a printer. The Export panel (M9) makes a PDF of the three views through the export service.


## Offline use

After the first visit to a production build (`npm run build`, then `npm run preview`, or any HTTPS deployment at the site root) the app opens
with no network. A hand-written service worker (`web/src/pwa/`, built by `web/pwa-plugin.ts`) caches the app shell only: HTML, JS, CSS, KaTeX
woff2 fonts, manifest and icons. It handles same-origin GETs for those files and page navigations. It never touches `/v1/*`, POSTs, other
origins or requests with `Authorization` or `X-Scribe-*` headers, so no student content is cached. It is not registered in dev or tests.
A new version starts only when every SCRIBE tab is closed, so an update cannot interrupt a sitting. The status line says "Ready to work offline"
only when the full cache is confirmed. **A sitting is not saved:** closing the page still loses it. Checked in headless Edge with the server
stopped, and with failed and successful updates; not tried in other browsers.

## Exam flow and exports (M9)

### Export service (optional, for Word and PDF only)

```bash
make backend-setup      # once: backend/.venv + requirements
make backend            # http://127.0.0.1:8000  (bind to 127.0.0.1 only; exports need no authentication; exam calls need SCRIBE_EXAMINER_SECRET, see backend/README.md)
```

Port 8000 may belong to something else on your machine. Run SCRIBE's service on a free port and tell the page where it is:

```bash
cd backend && .venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765     # .venv/bin/python on Unix
cd web && VITE_SCRIBE_API=http://127.0.0.1:8765 npm run dev     # set SCRIBE_CORS_ORIGINS for the service if the page is not on :5173 or :4173
```

Before any content is sent the page calls `/v1/health` and checks that the answer has SCRIBE's shape (`status: "ok"`, a pandoc version, typst).
If something else answers, or nothing does, nothing is sent, and the page says so and that everything else works offline. The service's
problem+json `detail` is shown as it is. LaTeX, HTML, Markdown and AIR JSON are made in the browser and never need the service; unsigned exam
sessions never need it either; a signed sitting does.

### Exam script (about 3 minutes: "Exam" in the left rail, then "Scripted demo" and "Play next step", or Alt+Enter)

The demo runs on its own session with a fake clock that moves in jumps. It is labelled as a scripted demo and shares nothing with a real sitting.

1. The examiner tries to start before approving: refused. Approves each question, starts.
2. The candidate dictates question 1 (a 4-step derivation). Nothing is checked or hinted.
3. "check my answer": refused. "switch to practice mode": refused, it is for the examiner.
4. 30 minutes pass; "how much time is left" answers. The examiner gives 10 extra minutes with a reason.
5. Time runs out: input is closed and nothing is submitted. A late attempt is refused and kept outside the answer.
6. "submit" asks for confirmation; "confirm submit" hands in. The examiner signs off (every chain is checked).
7. The bundle is exported and verifies; one changed word in a copy is detected and named.

For a real sitting use **Exam**, "Real sitting". The examiner console (a stub: no login, names are not authenticated) edits, adds and removes
questions, approves each, shows the compensatory-time rule (20 minutes an hour, rounded up, or an override), starts, pauses with a reason, gives
extra time with a reason, shows the integrity log, and signs off. Hand-over between the roles is an explicit step in both directions. While the
sitting is live, paused or past time (until it is handed in), the practice demos, the mode switch, the script runner, example dictations,
checking and every keyboard shortcut of the practice view are not on the page at all. Leaving needs the examiner's name and a confirmation that says
it ends the sitting. Navigating away from the page warns, because nothing is saved.

After hand-in the examiner downloads the answer script, the original-intent transcript and the transformation report (HTML, Markdown, LaTeX, Word,
PDF) and the bundle JSON, and can verify any bundle file. The bundle is **hash-chained, not signed**; the notice inside it says what that does and
does not show.

### Signed sittings (M11 part A)

In the examiner console, before the start, "How this sitting is recorded" offers **Unsigned (offline)**, the default, which asks no server for anything,
and **Signed (server)**. The scripted demo is always unsigned. For a signed sitting start the service with a secret and tell the page where it is:

```bash
cd backend && SCRIBE_EXAMINER_SECRET=<16 characters or more> .venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765
cd web && VITE_SCRIBE_API=http://127.0.0.1:8765 npm run dev
```

- **Before anything is sent** the page checks `/v1/health` and `/v1/keys`: SCRIBE's shape, an Ed25519 key, and the key the examiner pinned if one was pasted.
  The same check runs again before every use of the secret and after every loss of the network. Another program or another key: it says so and sends
  nothing more. The address must be https, or this machine; redirects are not followed.
- **The examiner's secret** is typed into an uncontrolled field, sent in one header of one call, and kept nowhere. Handing over to the candidate drops the
  examiner's token; the console asks for the secret again. Issuing a token replaces the earlier one of that role, which the page says.
- **Mirroring:** the page still compiles and runs the full grounding check. Each utterance and each group of changes (undo and redo too) goes to the server in
  order, one at a time per question, with a stable idempotency key. Every answer is recomputed (chain, hashes, content). An answer that is not what was sent,
  or a refusal for good, stops that question: "out of step with the signed record", in words, with everything kept on the device.
- **Network loss:** input stays open, the page says so, and the queue is sent when the server is back (1 to 30 s between tries). The server stamps words when they
  arrive. Words that arrive after it closed go to its late record, not the answer, and the question is out of step.
- **The server decides** state and time: examiner actions are applied here only after it accepted them (a lost answer is found out, not assumed), and the local clock
  follows its count. Input is closed when either side says so. Nothing submits by itself.
- **Handing in** waits for the queue. With anything unsent or out of step it is refused and lists exactly the words that would be missing; going on is a separate choice
  ("submit without them", or the button). Then the server's request and confirm. Voice also has "server status".
- **After sign-off** the server's signed record is downloaded and checked in the browser (digest, Ed25519 signature, chains, the sign-off receipt, the answer derived
  again) and compared with the local copy; differences are named. A key fetched from the same server is labelled as proving little. `withheld: []` in the record is
  shown as "Not determined by the server", beside what this device worked out. The answer script, transcript and report say that they are not signed and how they stand
  to the signed record. Session logs, times and hashes are not compared: they differ by design.
- **Try it for real (opt-in test):** with a throwaway server running, `SCRIBE_E2E_URL=http://127.0.0.1:8765 SCRIBE_E2E_SECRET=... npx vitest run src/core/exam/signed/e2e`.

**Known weaknesses of signed sittings**

- Closing or reloading the page loses the sitting here (there is a warning). The server's session goes on and cannot be rejoined; it is never submitted.
- A question that went out of step, for whatever reason, is not mirrored again in that sitting. So one late arrival during a pause costs the question its signed continuation.
- A server restarted with the same key and the same store is treated as the same server: the page cannot tell it from a lost connection. Another key or another store stops it.
- The server does not recompile the answer. Someone who changes the program in the browser can send words that were not said; the signature does not cover that.
- The candidate's token is in page memory and goes to whatever answers at the address with the right shape; only the signatures tell servers apart, and only if the key was pinned.
  Use https for anything but this machine.
- Browser events (focus, network) are reported at least once; each carries a number, so a repeated one can be recognised. The server's log has no navigation or read-back commands.
- Browsers without Ed25519 in WebCrypto cannot check signatures; the page then says "NOT checked".
- A browser may offer to remember the typed secret; that is outside the page.
- The server refuses labels over 500 characters, so the undo of a change whose label is almost that long would put the question out of step.

### Ask Claude to read this (M11 part D, optional, Experimental)

When SCRIBE cannot read a maths sentence it keeps it as typed, amber. In **practice mode, maths demo only**, the student may then press "Ask Claude to
read this" or say "ask Claude to read this" ("the second unread text"). Nothing in SCRIBE asks by itself, and nothing needs it.

```bash
cd backend && ANTHROPIC_API_KEY=<key> .venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8765     # PowerShell: $env:ANTHROPIC_API_KEY='...'
cd web && VITE_SCRIBE_API=http://127.0.0.1:8765 npm run dev
```

- **Before anything is sent** SCRIBE reads out the exact words and where they go (the local service, then Anthropic) and waits for a yes. The page then checks
  `/v1/health` and `GET /v1/parse`; with no service, another program or no key it says so in one sentence and sends nothing.
- **What is sent:** that one sentence, `mode: "practice"` and the read-back language. The service sends the sentence and the language to Anthropic with the
  service's own key, at api.anthropic.com. What Anthropic keeps, and for how long, is set by the account behind the key. SCRIBE's service logs and stores
  none of it. The key is read from the environment of the service and never reaches the page.
- **What comes back** is at most three trees, rebuilt from a flat list and checked on the server, then checked again in the page (which also refuses a name
  or a number it could not draw as what it is). Readings that mean the same are offered once. Each is shown as maths and spoken; "first", "second" or "none".
  One reading alone is not used by itself either.
- **A picked reading** replaces the amber words in one undoable step: T4 ops by the actor `ai_proposal`, `aiTouched`, with the dictation and the answer as
  its sources, and the student's words on display beside it. It is Not checked, whatever Claude said, and stays marked after edits, in read-back, in "show only
  AI-touched" and in exports. Undo brings the amber words back. Layer A is only added to.
- **Exams:** refused by the engine (by the `content_proposals` row of the capability table, and by the exam lock), by the op validator, by grounding, and by the
  service. Switching to scribe or assessment mode withholds a picked reading and throws away anything on its way. Any change to the document while
  waiting does the same, and it is said aloud.

**Weaknesses**

- Not run against the real API, so quality, speed (30 s limit) and cost are unknown. A cancelled or thrown-away request has already been sent and is paid for.
- A student can still pick a reading they did not say. SCRIBE shows its origin; it cannot tell.
- A picked reading is a standalone equation: it does not become a step or the problem of a derivation, so no checker applies to it.
- In an exam mode a picked reading is withheld with the words it came from (they are in Layer A); say undo before switching to get the amber words back.
- A service with a sitting live or paused in its own records refuses everyone. A sitting that is not on that service cannot be seen by it; only a locked-down
  device keeps a candidate from another program.

### Real vs stubbed (M9)

- **Real:** the session state machine and clock (monotonic: a clock change cannot add or remove time), compensatory time, the exam lock on every engine
  and store, the hash-chained session log, the refused-attempt record, the bundle builder and verifier, per-subject exports, SVG figures turned into PNG
  by the browser's canvas (the text description is kept when the canvas cannot draw), real Word equations and PDF through Pandoc and Typst.
- **Stubbed:** examiner login (in an unsigned sitting names are typed, not authenticated, and anyone holding the device can press any button; in a
  signed one the examiner is whoever has the secret); persistence (closing the page loses the session; there is a warning).
- **Not built:** the QR code on the answer script. No encoder was shipped because it could not be checked against an independent one here; the hash is
  printed in full instead.

### Known weaknesses (M9)

- The exam lock stops every path through the program's API; it cannot stop someone who edits the program in the browser. A signed sitting (below) puts the mode, the clock, the state and the op rules on the server; the full grounding check still runs only in the page.
- Integrity events are what the browser reports: window blur and focus, page hidden, offline and online, and a change of input source for words typed or
  spoken in the app. A keyboard dictation tool outside the page cannot be seen. In headless Edge a real tab switch was logged as "lost focus", but
  "regained" needs the page to be both visible and focused and headless Edge never reported focus back, so that half was only tested with synthetic events.
  Offline and online were tested with synthetic events too.
- The wrong-service and offline behaviour of the export client was tested with a mocked `fetch`; in the real browser it was only run against the real service.
- The PDF service first refused `\qquad`, `\;` and `\!` (422 `unsafe_content`); that is fixed and tested. Other TeX the service refuses
  will show its message as given. PDF fonts for Tamil and Hindi come from the machine (see `backend/README.md`); Tamil export was not exercised.
- Voice "export as HTML" or "Markdown" in the writing demo, and "export as HTML" in the code demo, still make those demos' own answer-only files. Every other
  export command uses the Export panel.
- Markdown files with figures embed the PNG as a data URI, so they are large (about 200 KB for the code demo). LaTeX with figures is a .zip with the PNGs.
- The microphone uses the Web Speech API where the browser has it (not in jsdom or headless Edge); it was not exercised with real speech.
- The web bundle is about 960 kB because the figure renderer uses `react-dom/server`; it is not code-split.
