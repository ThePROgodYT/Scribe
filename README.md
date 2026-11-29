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
| M7–M9 Code, Writing, Exam flow + exports | Planned |
| Backend (FastAPI + SymPy + Pandoc, Ed25519 policy tokens), Supabase migration | Planned |

### What is real vs stubbed right now

- **Real:** parsing, ambiguity questions, the CAS checks behind every "Verified", ops, undo, both hash chains,
  mode enforcement (T3/T4 refused and content feedback hidden in scribe/assessment), browser TTS read-back. Physics:
  rule-based claim extraction, derived diagram, graph and table, the M/L/T dimension checker and the ΣF = ma check.
- **Stand-in:** the in-app microphone (L2) uses the browser's Web Speech API. Physics understands a fixed set of
  sentence patterns for one block on one slope; anything else is kept as typed, amber. Oral defence is keyword rules.
  Tamil uses sentence templates and an unreviewed glossary.
- **Not built yet:** the SymPy backend cross-check, DOCX/PDF export, signed exam tokens, demos 4–5.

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

Some output is registered notation and not literally spoken: f and N for friction and the normal force, "Weight" for
gravity, sentence numbers, "restated in" notes, the side a perpendicular arrow points to, where arrows start, and the
integral that "the integral is …" refers to. So "every output is checked against the words" is accurate;
"every token was spoken" is not.

The op log is never cleared: starting a new document is logged as deletes. Its hash covers every recorded field.
