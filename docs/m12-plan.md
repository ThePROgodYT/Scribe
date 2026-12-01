# M12+ plan: the v0 frontend on a real backend, and the guided demo

Source: the owner's "Master backend engineering" prompt (2026-11-30) and `project(1).zip` (a v0 export), imported
unchanged as `frontend/` (Next.js 16, React 19, Tailwind 4; type-checks clean, builds 20 pages). The prompt asks to
inspect first; this file is that audit. Nothing below is built unless it says so.

## What exists

- `frontend/`: the new UI. **No backend, no auth, no persistence.** All data comes from `lib/mock-data`, seven services in
  `lib/mock-services` and component state. `next.config.mjs` ignores type errors at build (to be turned off).
- `backend/`: FastAPI (M9-M11). Exports (real Word equations, PDF), signed exams, SymPy checks, the Claude parse path. SQLite,
  under `/v1`. No accounts.
- `web/`: the M1-M11 app. Its TypeScript core is the only working knowledge compiler (maths, physics, music, code, writing).
- `supabase/migrations/001_init.sql`: the trust-layer schema, never applied to a hosted database.

## Feature map

| Feature | Frontend today | What it needs |
| --- | --- | --- |
| Authentication | None. "Sign in" links straight to `/app`; profile is hardcoded ("Avery Morgan") | Sign-in page, session, token on every call |
| Documents | `documents-library`, `dashboard`: local state, unsaved. `document/[id]` falls back to the first sample for any unknown id | CRUD, duplicate, favourite, filters on real dates, 404 |
| Versions / undo / history | Modal with sample versions; Undo, Redo, Compare and Restore only show a toast | Versions, restore, undo |
| Compiler | `create-workspace`: timed fake stages, always the projectile sample whatever is typed | `compiler/compile`; stages only if real |
| Object editing | `ObjectEditor`: any command gives the same hardcoded result | `objects/{id}/edit` with a version check |
| Semantic Lock | Toggle and buttons show notices; hardcoded before/after | Original kept, transformations, accept/reject/restore |
| Ambiguity | One hardcoded question | Real questions, saved answers |
| Validation | Hardcoded findings ("2 of 3 checks") | Deterministic checks with honest limits |
| Subjects (9 pages) | Hardcoded examples | Stay as labelled examples; link to the workspace |
| Languages (6) | Selects that do nothing | Stored; Tamil input works in maths and physics only; the rest needs a provider |
| Voice | Simulator inserting a fixed sentence | Browser speech where present; otherwise say so |
| Oral defence | Keyword feedback, unsaved | Sessions, questions from the document's concepts, evidence, no score |
| Knowledge graph | Hardcoded. **Bug:** the related-concept button "Rate of change" selects an id that does not exist and crashes the page | Persisted nodes, edges, evidence; edit and delete |
| Exam | Local timer and answers; hint in Practice; "simulate submission" | Server timer, modes enforced by the server, explicit completion |
| Export | "Preview only" | The existing DOCX/PDF service, private files, job status |
| Settings | Local, unsaved except theme | Preferences API |
| Guided demo | None | New (below) |
| Analytics | `@vercel/analytics` runs in production without consent | Off unless consented |

## Decisions

1. **Both frontends stay.** `frontend/` becomes the product; `web/` stays as the offline and signed-exam reference, with its tests.
2. **One backend.** `/api/v1` is added to the existing FastAPI app; `/v1` and its guards are untouched.
3. **Compiler without an AI key.** The tested TypeScript core is bundled and run by the backend in a Node worker, so
   maths, physics, code, music and writing compile for real. An AI provider is optional behind one interface. Words neither can
   read are kept as text, marked unread; no sample is substituted. Anything an AI wrote is labelled and never Verified.
   The UI's four states map from verdicts: verified and consistent -> "consistent" (with the exact word shown), conflict and
   invalid -> "inconsistent", unchecked -> "not-validated"; "needs-review" is an open question, warning or unread text.
4. **Database.** PostgreSQL, SQLAlchemy 2, Alembic, RLS on every user table, tested on a real Postgres engine. Every request runs as
   a non-owner role with the user's id set, so RLS applies to the API too. UUID keys, versions, soft delete.
5. **Auth.** Supabase Auth JWTs, verified by the backend. Without a Supabase project, an explicit development sign-in (off by
   default, refused in production) issues tokens of the same shape.
6. **Exam modes.** The three UI modes map to scribe, practice and assessment of the existing policy matrix, checked on the server.
   Nothing submits by itself. Assessment calls never reach an AI provider.
7. **Guided demo.** Deterministic, works with the backend stopped, ten steps and a final one, labelled as a demonstration.

## Owner's answers (2026-11-30)

- `web/` stays (decision 1 confirmed).
- A Claude API key will be provided later. Build the compiler (decision 3) so it works without one; add Claude behind the provider
  interface and test it with a stand-in until the key is in `backend/.env` (git-ignored).
- No Supabase project for this yet: build on local Postgres with Supabase-shaped tokens; do not create hosted resources.
  **Later the same day:** the owner made an empty Supabase project and said "build". Its URL is in `backend/.env` (git-ignored). The owner runs the setup there; the agents do not connect to it.
- The guided demo is built last, after the app is complete.

## Milestones (a commit after each; agents per CLAUDE.md)

| | What | Agent | Done when |
| --- | --- | --- | --- |
| M12 | Postgres schema, Alembic, RLS, auth, users, preferences | core-architect | RLS attack tests pass on real Postgres |
| M13 | Documents, versions, objects API; API client; sign-in; dashboard, library, settings connected | core-architect, then demo-builder | Create, edit, reload and find it again in a browser |
| M14 | Compiler worker, object editing, Semantic Lock, ambiguity, validation, provenance; create workspace connected | core-architect | Every seeded example compiles and checks; unread words kept (backend: built) |
| M15 | Oral defence, knowledge graph, exam, exports, voice; pages connected (A and B, backend: built) | core-architect (exam), demo-builder | Mode separation tests; a real DOCX and PDF downloaded |
| M16 | Guided demo (after M15) | demo-builder | Keyboard, screen-reader structure, reduced motion, backend stopped |
| M17 | Accessibility audit, full run, deployment docs, status table | demo-builder, test-runner | Prompt Part 20 checked item by item |

**M12 is built** (2026-11-30; `backend/app/api_v1`, `backend/migrations`, `backend/README.md`). Tested on real PostgreSQL 16.15 on this machine, started and removed
by the tests: the attack list directly and through HTTP, with and without privileges and triggers, and on databases broken on purpose (it fails there, as it must); tokens
(HS256 and JWKS), pooling, concurrent first sign-in, migrations up, down and up. **Supabase is prepared, not tested:** `supabase/setup` (roles, for the owner to run), connection rules (verify-full, session pooler only) and an opt-in
`devtools.hosted_check` ran against a *simulation* of Supabase's roles and defaults on local 16.15, with a stand-in pooler. **PostgreSQL 18 is unverified:** in the last run where it started, every one of its tests
passed but one, which lost its connection while the computer slept; since 18:55 that day Windows Smart App Control blocks the 18.6 `initdb.exe` (an unsigned file). Its tests now run only with `SCRIBE_TEST_PG18=1`, and then
end in errors here; a run without it says that 18 was not tested. **Not tested: Supabase (real roles, pooler, tokens; its public JWKS was looked at once), PostgreSQL 17, Linux, and
any browser** (no frontend wiring in M12). Left for later: accounts closing, erasure and export (M15A); analytics consent; `/api/v1` knows nothing of a running exam yet, which M13 and M15 must
settle before documents can be opened there.

**M13, backend, is built** (2026-11-30; `documents.py`, `document_routes.py`, `payloads.py`, migration `0002`; contract in `backend/README.md`): documents, original words, objects, history, bin, idempotent creates. Tested on PostgreSQL 16.15
here only, with the M12 attack list on every new table and new attacks (children of another's document, the same id, cascades, history of the deleted, copies from another's version, forged verdicts). **PostgreSQL 18, 17 and Supabase: not tested.**
The frontend part of M13 is not in this.

**Exam question, settled for documents as far as it can be now:** documents are practice work only (`documents.mode` takes one value, which the app cannot write), exam credentials stay refused, and nothing of a sitting touches `/api/v1`. What is *not* held: a
candidate in a signed sitting can open their own documents elsewhere, because a `/v1` sitting has no account. **M15 must** bind a sitting to an account in this database; hide documents, words, objects and versions by a restrictive policy
while that account sits an exam (so that it holds for every endpoint, old tokens included); decide what a sitting reads of a user's own work, if anything; and keep exam answers in their own tables with the T3/T4 rule in the
database (`blueprint.md`), never in `documents`.

**M14, backend, is built** (2026-11-30; `backend/compiler`, `compiler.py`, `compiled.py`, `compile_routes.py`, `ai.py`, migration `0003`, `supabase/setup/002`; contract in `backend/README.md`, "Compiler"): the TypeScript engine, unchanged, in a Node process per request; compile,
edit by command, answers, checks and cascades, Semantic Lock, provenance, speech, and an AI behind one interface (off without a key). Every practice step of every seeded demo script (84, in 27 documents, five subjects) gives the same nodes and verdicts as the engine driven directly; the 12 steps
in exam modes have no place in `/api/v1`. Tested on PostgreSQL 16.15 and Node 24.15 on Windows only. **PostgreSQL 17 and 18, Supabase, Linux, the real Claude API, and any browser: not tested.** The frontend part (create workspace) is not in this. What the two paragraphs below ask for is
settled: a login role `scribe_compiler` (no membership), versions made in the same transaction, `validate` after undo, restore and duplicate, an AI's words noticed when typed in again (with the limits in the README), and `ANTHROPIC_API_KEY` read from the environment or `backend/.env` by both
`/api/v1` and `/v1/parse`. Left for later: physics beyond the incline, readers for four subjects, a polish that is not simulated, a compiler service apart from the API process, jobs with progress, whether a student may compile while sitting an exam (M15).

**M14 must also:** write verdicts, classes, makers, sources and `air` as a role of its own (say `scribe_compiler`) with policies and column grants of its own, because `scribe_app` has none of these and a `SECURITY DEFINER` function is not allowed
(`rls.gaps` then has to know that role); make a version in the same transaction as it changes objects (duplicate and undo copy versions, not rows); check again after undo, restore and duplicate, which drop all verdicts; and notice when a student re-types an AI's
words into a new object, which the database cannot.

**M14 must resolve:** `backend/.env` is read by `/api/v1` only; `/v1/parse` reads `ANTHROPIC_API_KEY` from the environment only, so a key put in `backend/.env` is not seen yet.

**M15A, backend, is built** (2026-12-01; contract in `backend/README.md`, "Exports, oral defence, knowledge graph, leaving"; migration `0004`, `supabase/setup/003`): exports of stored documents, oral defence, the knowledge graph, rate limits, one's own data, closing an account. Exams are
**M15B** and not in it. Tested on PostgreSQL 16.15, Node 24.15, Pandoc and Typst on Windows only; **PostgreSQL 17 and 18, Supabase, Linux, and any browser: not tested.** The `/ai` route now answers the same 404 as the others before anything else. Left for later: drawings in exports, levels and
transfer questions, decay of evidence, limits shared by several processes, deleting the sign-in service's user. M15B must still do what is written above, and should replace the refusal of oral defence and graph for *everyone* while any sitting is open by one for the account that sits.

**Minors, to be decided by the owner with counsel before anyone under 18 uses the knowledge graph** (blueprint section 16): SCRIBE stores no age, so it cannot tell. The graph is off for everyone until a yes, holds only what was asked to be kept, profiles nothing and is shown to nobody; whether that is "behavioural
monitoring" of a child (DPDP section 9) is not ours to say. Needed first: (1) how an age or an institution's word for it is learned, and what is kept of that; (2) verifiable consent of a parent, or of a lawful guardian (rule 11), where it is stored and how it is withdrawn, since the consent in `consents` is the account holder's own; (3) whether the same holds for oral-defence
answers, which are stored too, and for documents; (4) whether the graph must be refused, not just off, for an account that is or may be a minor's; (5) how long any of it, the consent record and the kept id of a closed account may be held. Until then: do not offer it to minors. A database role or a policy can enforce (4) the way it enforces consent now.

**M15B, backend, is built** to this design (2026-12-01; written before the code, and followed; contract in `backend/README.md`, "Exams"). Tested on PostgreSQL 16.15 and Node 24.15 on Windows only; **PostgreSQL 17 and 18, Supabase, Linux and any browser: not tested.** Left for later: a drawn script, one paper for a class, scheduled starts. *One engine.* The tested `/v1` trust layer is the exam engine: `ExamSession` (states, clock, compensatory time, late record), `policy`, `chain`, `ops`, `audit`, `tokens`, `keys`, unchanged; `app/api_v1/exams.py` subclasses its `Service`
and gives it a PostgreSQL store behind the same `Repository`/`Tx` interface. `/v1`, its SQLite file, its guards and its tests do not change. *Where the answers live.* In PostgreSQL (migration `0005`), in tables of their own, because the lock on the account's practice work, the sitting's state and the answer's words must
change in one transaction (start against edit, submit against write), and two databases cannot do that. The chain rules are the same: next row only, previous hash, append-only, T0/T1 by the student or the system only, the mode and the started paper fixed; the database also recomputes the hash of every word entry. They hold for
every role that serves requests. *Roles.* A fifth login role `scribe_exam` (`supabase/setup/004`) alone reads and writes exams; `scribe_app`, `scribe_compiler` and `scribe_eraser` have no right on an answer and see only their own user's row of `exam_locks`. An examiner is an account with a row in `examiners`, which only
`python -m app.api_v1.examiners grant ACCOUNT_ID` (as `scribe_owner`) writes. A candidate is an account that gave a one-time code: 80 random bits, SHA-256 at rest, expiring, bound to one exam; the row is visible in the database only to who holds the code. One exam has one candidate, as a `/v1` session has; a class is one exam each.
*The sitting.* `draft -> questions_approved -> live <-> paused -> time_up -> submitted -> signed_off`, and `closed`: ended without submission, by the examiner with a reason, or by itself 24 hours after the start. Nothing submits itself. Starting needs the candidate's "ready" (after the notice) at most an hour old. Every candidate
call carries the account's sign-in *and* the Ed25519 policy token that `connect` gives; a second device must say `take_over`, which ends the first one's token, and each connection is in the signed log, so a page that closed can come back. *The lock.* From start to submission or closing the account has a row in `exam_locks`
(primary key: the account, so one sitting at a time), made and removed only by the exam's own change of state. While it is there, restrictive policies hide and refuse every practice table (documents, words, objects, versions, compilations, readings, defence, graph, consent, keys) for the app, the compiler and the eraser; a trigger
that takes an advisory lock on the account settles the race with a write that began before; `Database.user_session` turns it into `403 exam_in_progress` for every endpoint but one's preferences and the sitting itself. The refusal of everyone while a `/v1` sitting is open stays for `/v1` sittings only, which have no account to narrow it to; an account's
sitting closes nothing for anyone else. *Compiling.* The unchanged engine in its exam mode and locked as in `web/` (`compiler/exam.ts`, a bundle of its own, so practice's engine hash does not move): the question's words are replayed with fixed ids, the changes must begin with the stored ones, and the new ones are proposed, checked and sealed by the trust layer.
Grounding is the engine's; what it withholds is withheld. No verdict leaves the worker. If it fails the words are kept, marked not worked on, and never lost. *The record* is `scribe-server-record@1`, signed, and the script is `scribe-answer-bundle@1` made and verified by `web/src/core/exam/bundle.ts`. Nothing is graded.
*Integrity events* are the five of the engine (focus, network, input source), connections, clock drift and refused attempts. No camera, microphone recording, keystrokes or timing of typing, screen, other tabs, address or device fingerprint is recorded; the notice says so. *Leaving.* An account cannot be closed during its sitting, or while a sitting it runs is open
(at most 24 hours). A closed account's exam rows stay whole: they are the examining body's record, and a signed chain with a hole verifies nothing. They name accounts by id only; the name on the paper is the examiner's.

M16 (the guided demo) comes after the app works (M12-M15): the owner's choice.

## Needs from the owner

- ~~A Supabase project~~ made. Now: the steps of "Supabase setup" in `backend/README.md`, and the output of `hosted_check`, before anything can be called tested on Supabase.
- Optional: an AI provider key. Docker is installed but its engine was not running at audit time; an embedded Postgres can be used instead.
