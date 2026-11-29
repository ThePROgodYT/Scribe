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

Pick **Physics: rough incline** (the hero demo) or **Maths: integration by parts**, and press **Play next
step** (or Alt+Enter) to present it live.
Everything runs in the browser, offline. There is no backend or API key.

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
make test          # or: cd web && npm test
```

## Status

| Milestone | State |
| --- | --- |
| M1 Core maths compiler (lexicon EN/IN-EN/Tamil/Hindi, N-best Pratt parser, materiality, LaTeX/speech, CAS) | Built and tested |
| M2 AIR store (ops + inverses, undo/redo, hash-chained ledger and op log, policy, grounding, dependency DAG) | Built and tested |
| M3 Speak-to-Edit (read ×3 levels, read what changed, change denominator, take X common, undo the last N, delete with confirmation, where am I) | Core built |
| M4 Demo 1 Maths | Built, with a UI click-through test |
| M5 Demo 2 Physics hero demo | Built, with a UI click-through test and a run in headless Edge |
| M6 Demo 3 Music (swara grid, Western staff with Sa = C, WebAudio plain tones, meter Verified, raga Consistent, anya-swara warning, MusicXML + MIDI export) | Built, with engine, export and UI click-through tests. Exporters are hand-written and not yet opened in a notation app; one raga and one tala only; gamakas not modelled |
| M7 Demo 4 Code (binary search in plain English: one IR, pseudocode + Python + flowchart views, CFG comparison, in-browser interpreter, student/AI tests, Ochiai localisation, voice edits, .py and HTML export) | Built, with engine, grounding, mutation, CPython-comparison and UI click-through tests (all three modes). The interpreter runs a Python subset, not CPython; fault localisation is a heuristic |
| M8–M9 Writing, Exam flow + exports | Planned |
| Backend (FastAPI + SymPy + Pandoc, Ed25519 policy tokens), Supabase migration | Planned |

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
- **Not built yet:** the SymPy backend cross-check, DOCX/PDF export, signed exam tokens, demo 5.

### What grounding guarantees in scribe and assessment modes

Every op group is applied to a working copy. Each touched node, and each node downstream of it, is then recomputed
from the Layer A entries it cites and compared field by field. A mismatch, a bad span or a node type with no
registered rule rolls the whole group back. The T0/T1 label and the citation are never taken on trust.

- **Maths:** recompiled from the cited dictation, then the cited clarification answers and voice edits are replayed.
- **Physics:** the whole document is replayed from the cited dictations and commands.
- **Derived in exam modes:** the diagram has only arrows whose direction was stated. The table has only stated symbols,
  values and units. No graph, computed value, dimension or modelling assumption is produced.
- **Mode switch:** physics is recompiled under the new rules. Other content that cannot be reproduced is withheld, and
  undo does not cross the switch.

It does **not** guarantee:

- that the ledger holds what was really said. The client is trusted to append to it and to hold the mode, until the
  signed backend exists. Hashes detect edits to a log, not a client that rebuilds the whole log;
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
- The HTML print page has not been opened in a printer or PDF pipeline; PDF waits for M9.
