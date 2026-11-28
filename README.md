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

Pick **Maths: integration by parts** and press **Play next step** (or Alt+Enter) to present it live.
Everything runs in the browser, offline. There is no backend or API key.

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
| M5 Physics hero demo | Next |
| M6–M9 Music, Code, Writing, Exam flow + exports | Planned |
| Backend (FastAPI + SymPy + Pandoc, Ed25519 policy tokens), Supabase migration | Planned |

### What is real vs stubbed right now

- **Real:** parsing, ambiguity questions, the CAS checks behind every "Verified", ops, undo, both hash chains,
  mode enforcement (T3/T4 refused and content feedback hidden in scribe/assessment), browser TTS read-back.
- **Stand-in:** the in-app microphone (L2) uses the browser's Web Speech API.
- **Not built yet:** the SymPy backend cross-check, DOCX/PDF export, signed exam tokens, demos 2–5.
