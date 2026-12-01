# SCRIBE: what is real, what is not (status as of 2026-12-01)

Written from the repository only: the code, the tests that exist, the README files, `docs/m12-plan.md`, `docs/blueprint.md`, `frontend/docs/*` and
`git log`. The tests were not run to write the tables; the last full runs are in section 5. So "tested" below means: a test file exists in the
repository for it, and a commit message or README says it passed on the machine it was built on. Run `make test` and the frontend tests yourself to see
today's result. Where nothing in the repository shows a test, the word "tested" is not used.

The owner's master prompt ("Master backend engineering", 2026-11-30) is **not** in the repository. This page uses the feature map of `docs/m12-plan.md`
(which was made from it), the eight innovations of `docs/blueprint.md` section 4, and the milestones M1 to M16. "Part 20" of the prompt, which M17 says
to check item by item, is not in the repository, so it cannot be checked here: please send it if you want that.

## 1. The words used

| State | Meaning |
| --- | --- |
| **Works** | Built, and a test file in the repository covers it. The "how tested" column says where and on what |
| **Experimental** | Built, labelled Experimental in the product or in the blueprint, and the quality of the result is not established |
| **Simulated** | Stands in for something it does not do (fixed rules, a stand-in server, a made-up copy of Supabase) |
| **Not built** | Not in the repository, or only a notice that it is missing |

## 2. What was never run, anywhere (read this first)

Everything below is stated in the repository's own documents. Items marked (my search) are what I found by searching the code; not by running anything.

| Never run | What that means for you |
| --- | --- |
| **Supabase** (real roles, pooler, tokens, dashboard editor, CA certificate) | The database part was tested on a copy of PostgreSQL 16 made to look like Supabase (`backend/tests/supabase_like.py`, a small stand-in for the pooler). Real Supabase tokens, their claims and the public key list were never met by this code. The setup scripts and `hosted_check` have **never been run** there |
| **Linux** | All backend tests and all browser checks ran on Windows. Never run on Linux: the process limits, the 0600 permission of the key file, Node's `--permission` flag, fonts for PDFs, Pandoc/Typst from the Python packages, the container recipe |
| **PostgreSQL 17** (what Supabase is expected to run) and **18** | Only 16.15 is tested. 18 passed all but one test once, then Windows Smart App Control started blocking its programs; its tests need `SCRIBE_TEST_PG18=1` and end in errors on that machine |
| **The real Claude API** | Never run: the optional "read this with Claude" path (`/v1/parse`) and the AI reading of `/api/v1`. Tested with stand-ins that send nothing. Whether the API accepts the requests, and whether its readings are any good, is unknown |
| **A real microphone** | The browser's speech recognition is used where it exists. Never tried with real speech (not in headless Edge or in the tests) |
| **A screen reader** (NVDA, JAWS, VoiceOver, TalkBack) | Never run with any. The pages were built to its rules and tested with code that reads the page structure (roles, names, live regions), which is not the same as listening |
| **Blind or low-vision users** | Never |
| **Other browsers** | Browser checks were done in headless Chrome and headless Edge only (commit messages; `frontend/tests/support/browser-pass-*.mjs`). Firefox and Safari: never |
| **Phones and tablets** | Never (no real device, no emulator run mentioned) |
| **Vercel, and a container** | The frontend has never been built on Vercel; the Dockerfile has never been built (`backend/Dockerfile.example`) |
| **A load test, an outside security test, a restore from backup** | Never |
| **Tamil reviewed by a teacher** | Never. The Tamil physics words are marked "needs teacher review" and no reviewer has seen them |
| **Tamil PDF output** | "Tamil export was not exercised" (README) |
| **Word documents opened in Word, MusicXML/MIDI in a notation app** | The README says the music exporters were "not yet opened in a notation app". DOCX files were opened by the project's own checks (python-docx and others), not by Word itself: not verified |
| **Real exams with real candidates** | Never |

## 3. Uncommitted work

Everything up to M17's documents is committed. Left out on purpose: the pitch deck and the demo video (`docs/pitch`, `docs/demo-video`); that is yours
to decide. What is on GitHub and on Vercel is older: see `git log origin/main`.

## 4. Feature table

Evidence names test files and commits; counts of tests come from the README at the time and are not re-checked here.
"Owner must" is what only you (or someone you hire) can do.

### 4.1 The product (the new site `frontend/` on the API `/api/v1`)

| Feature | State | Limits | Evidence | Owner must |
| --- | --- | --- | --- | --- |
| Sign-in, sign-up, email confirmation and password reset with Supabase | **Works** against a stand-in; **never against real Supabase** | A new password can be set only from the emailed link, and saving it signs out every device. That rule is in the page: someone holding a signed-in session can call Supabase directly, so switch on **Secure password change** there, and then try one reset with a real email: whether that setting also blocks the reset was not verified. How Supabase marks a recovery session was not verified: if it differs, reset refuses everyone (`frontend/docs/auth-sign-up.md`). A token stays valid until it expires | `frontend/tests/sign-in.test.tsx`, `sign-up-*.test.ts(x)`, `auth-config.test.ts`, `session-races.test.tsx`, `gating.test.tsx`; `backend/tests/test_api_v1_auth.py`, `test_tokens.py` | The Supabase steps, email templates and redirect addresses; try sign-up and reset once with a real email |
| Development sign-in (any email) | Works, **for development only** | Anyone who can reach the server is anyone. The server refuses it in production | `test_api_v1_auth.py`; settings code | Never switch it on in production |
| Accounts, preferences | **Works** on PostgreSQL 16.15 | Not on Supabase, 17, 18, Linux | `test_api_v1_rls.py`, `test_api_v1_migrations.py`, `test_api_v1_http.py`, `test_api_v1_supabase.py` (simulation); commit `2724a2c` | Run the real Supabase check |
| Row security: one user cannot see another's rows | **Works** on PostgreSQL 16.15 (attack list directly, through HTTP, with every privilege opened, and on databases broken on purpose where it must fail) | An attacker who can run SQL as the app's role, or who takes over the API process, is not stopped. Supabase's own administrators can read everything | `backend/tests/rls_attacks.py`, `test_api_v1_rls.py`, `test_api_v1_exams_rls.py` | A penetration test by an outsider |
| Documents (create, list, search by title, favourite, duplicate, bin, delete for good) | **Works** | 500 documents per user; search is titles only; 20000 characters per words piece | `test_api_v1_documents.py`; `frontend/tests/documents-*.test.tsx`; commits `b4626ed`, `6102605` (checked "in Chrome on the real backend and PostgreSQL 16") | |
| The student's original words kept exactly | **Works** | A trigger refuses edits even by a superuser who has not switched it off | `test_api_v1_documents.py`, `rls_attacks.py` | |
| Versions, undo, redo, restore, history | **Works** | Newest 100 versions per document (4 MB); title, status, favourite, bin and words are not undone | `test_api_v1_documents.py`; `documents-page.test.tsx` | |
| Idempotent creates, conflict ("someone changed it") handling | **Works** | In the tab's memory only | same; `documents-create.test.tsx` | |
| Compiler: words to checked objects | **Works** for five subjects, in English; Tamil for maths and physics | See subjects below. Compile is one synchronous call (up to 10 s); no stages are shown because there are none | `test_api_v1_compiler.py`: all 84 practice steps of 27 seeded documents give the same result as the engine run directly (`backend/compiler/golden.json`); `compiler-*.test.tsx`; commits `28ad787`, `82b7d47` ("checked in Chrome on the real backend for all five subjects") | |
| Words the compiler cannot read | **Works** | Kept as text and marked unread; no sample is substituted | same | |
| Speak-to-Edit (by command, on one object) | **Works** | Fixed patterns, not a language model; "change it to ..." is refused. More than one object: refused | `web/src/demos/speakToEdit.test.ts` (495 cells: 33 classes x 5 subjects x 3 modes) and `test_api_v1_compiler.py` | |
| Questions when words are ambiguous | **Works** | Only where the engine's readings give different numbers | `test_api_v1_compiler.py`, `compiler-page.test.tsx`; `web/src/core` tests | |
| Verdicts (Verified, Consistent, Unchecked, Conflict, Invalid) shown as word plus icon | **Works** | "Verified" only when a deterministic checker proved it. A checker over 2 s gives Unchecked. Nothing an AI wrote can be Verified (a database rule). The server is stricter than the browser in places (sqrt(x^2) = x) | `backend/tests/test_verify.py`, `test_api_v1_compiler.py`, `frontend/tests/compiler-page.test.tsx` | |
| Semantic Lock (original kept, transformations T0 to T4, accept/reject/restore) | **Works** | "Polish" is **Simulated**: fixed rules and one unsafe rule on purpose, no AI. It is labelled where shown | `test_api_v1_compiler.py`; `web/src/demos/writing*.test.ts` | Decide whether real students see the simulated polish (`docs/deployment.md`, section 22) |
| Provenance (which words made which object) | **Works** | Spans in UTF-16 units; "typing an AI's words in by hand" is noticed only for the same text (see README limits) | `test_api_v1_compiler.py` | |
| Subject: mathematics | **Works** | Sentences that are not maths are kept as words and marked | `web/src/demos/maths*.test.ts`; compiler tests | |
| Subject: physics | **Works, narrowly** | **Blocks on inclines only**; other physics gives "no claim was found" | `physics.test.ts`; compiler tests | |
| Subject: computer science | **Works, narrowly** | A fixed grammar for small imperative algorithms; the interpreter is a Python subset, not CPython | `code*.test.ts` (including a CPython comparison table) | |
| Subject: music | **Works, narrowly** | One raga (Mayamalavagowla) and one tala (Adi). Exports not opened in a notation app | `music*.test.ts` | A music teacher to look at the output |
| Subject: humanities (writing) | **Works, narrowly** | No fact is ever checked. Self-corrections that cannot be placed with certainty stay as typed | `writing*.test.ts` | |
| Subjects: chemistry, biology, geography, engineering | **Not built** (pages say "no reader for this subject yet") | Words are kept as one paragraph per piece | `frontend/tests/subjects.test.tsx` | Decide order of the next subjects |
| Languages | **Partly** | Six are stored; only maths and physics read Tamil; nothing is translated; Hindi is in the maths lexicon (`lexer.ts`) | `web/src/core/math` tests; `frontend/lib/compiler/words.ts` | A Tamil teacher's review; decide on translation |
| Voice input | **Works where the browser has it; never tried with real speech** | Text goes into the box and is never sent by the control; some browsers send audio to their maker, and the page says so first | `frontend/tests/*` check the notice and the box, with a fake | Try it on real phones and in each browser |
| Reading aloud | **Works where the browser has it** (`speechSynthesis`) | Never heard through a screen reader; rate from preferences | `compiler-page.test.tsx` and the demo tests (fake speech) | |
| Oral defence | **Experimental** | Ten fixed questions in four subjects; English only; patterns of English words, so it misses right answers in other words and can be pleased by wrong ones. **No score, no pass or fail.** No levels, transfer questions or contradictions | `test_api_v1_practice.py`; `oral-defence.test.tsx`; commit `ed0da8d` | |
| Knowledge graph | **Works, opt-in only** | Off until a yes to a notice; "never mastery"; **not for minors until counsel decides**; no decay, no "needs practice" | `test_api_v1_practice.py`; `knowledge-graph.test.tsx`; commit `ed0da8d` | **Legal review** (DPDP section 9); consent text |
| Exam, backend (accounts, one-time codes, signed records, lock on practice work) | **Works** on PostgreSQL 16.15 and Node 24.15 on Windows | One process; clock in memory; nothing graded; no drawn script; no scheduled starts; no uploaded papers; one exam per candidate | `test_api_v1_exams.py`, `test_api_v1_exams_rls.py`, `exam_attacks.py`, `compiler/exam-golden.json` | Run it on Supabase |
| Exam, pages in the new site (examiner and candidate) | **Works**; two Chrome browsers on the real backend and PostgreSQL 16 passed 38 of 38 checks (paper to signed record, lock on practice, reload and take-over, network loss, pause, time running out on the real clock, hand-in) | Never with a screen reader, real speech, another browser, a phone, or a real candidate. Words not yet accepted by the server live in the open page only. Undo and redo are commands, not buttons | `frontend/tests/exam-*.test.ts(x)`, `tests/support/browser-pass-exam.mjs` (that script uses a stand-in; the real-service run was made with a changed copy of it, which is not in the repository) | Grant examiners; a trial with a blind candidate and a real scribe |
| Exams in the older `web/` app, signed against the older server (`/v1`) | **Works** (M9, M11) | The page cannot rejoin a signed sitting after it closes; the server checks citations, not full grounding; the examiner is whoever holds a shared secret | `web/src/core/exam/**` tests; `backend/tests/test_trust_api.py`, `test_exam_parity.py`, `test_server_record.py`; commits `38368e9`, `4e588c1`, `6b46d18` | |
| Export: Word, PDF, LaTeX, HTML, Markdown of a stored document | **Works** on Windows | Made while the browser waits (50 s at worst) and **stored nowhere**; diagrams and graphs become text and tables (**no drawing in the file**); PDF/UA not claimed; Tamil and Hindi PDFs need system fonts (never tried); an equation that cannot become a real one refuses DOCX and PDF | `test_api_v1_practice.py` (real DOCX and PDF opened), `test_exports.py`, `frontend/tests/export.test.tsx` | Test Tamil PDFs; open files in real Word |
| Your data (download everything), closing an account | **Works** on PostgreSQL 16.15 | Closing is immediate and final. **Nothing asks for the password again**. The person's sign-in record at Supabase is **not** deleted (you must). Exam rows are kept by design. Backups keep data until they expire | `test_api_v1_practice.py`; `your-data.test.tsx`; commit `ed0da8d` | Re-authentication task; a procedure for deleting the sign-in user |
| Settings | **Works** | `knowledge_graph_visible` is a way of showing, not consent | `settings.test.tsx`; `test_api_v1_*` | |
| Rate limits | **Works** | In one process's memory; behind a proxy all users share each per-address limit (`docs/deployment.md`, section 16) | `test_api_v1_practice.py`, `frontend/tests/rate-limit.test.tsx` | |
| Command palette, templates, subject pages, landing page | **Works** | Subject examples are labelled "Example, not computed"; the example text comes from the seeded scripts | `palette.test.tsx`, `starting-points.test.tsx`, `subjects.test.tsx`, `shell-landing.test.tsx`; commit `31ff881` | |
| Analytics | **None** | The old `@vercel/analytics` is not among the dependencies now | `frontend/package.json` (my search) | |
| Guided demo (`/demo`, `/demo/presentation`) | **Works, mostly rule-based** | Physics Newton's second law only; a Tamil sample is predefined; voice step is simulated; the knowledge graph evidence is seeded and labelled; the 2:30 video exists (`docs/demo-video/`) | `demo-logic.test.ts`, `demo-timeline.test.ts`, `demo-ui.test.tsx`, `scribe-core.test.ts`; commit `b0025fe`; `frontend/docs/demo-status.md` | |

### 4.2 The blueprint's eight innovations (section 4)

| Innovation | State | Limits | Evidence | Owner must |
| --- | --- | --- | --- | --- |
| 4.1 Knowledge compiler | **Works** for five subjects (above) | A Pratt parser and fixed rules, no AI needed | M1 to M8 commits, `web/src/**.test.ts`, `golden.json` | |
| 4.2 Cross-representation consistency | **Works** for maths and physics (hero demo), music, code, writing (as built) | Physics only on inclines; consistency of prose is rule-based | `physics.test.ts`, `maths.test.ts` | |
| 4.3 Semantic Lock | **Works**; polish **Simulated** | See above | see above | |
| 4.4 Ambiguity interruption | **Works** | Only when readings differ materially (numeric probing) | `web/src/core/math` tests | |
| 4.5 Speak-to-Edit | **Works** | Fixed patterns | see above | |
| 4.6 Oral defence | **Experimental** | See above | see above | |
| 4.7 Multilingual thought, English output | **Partly** | Tamil in maths and physics only; Hindi lexicon for maths | `web/src/demos/tamil.ts`, core tests | Tamil teacher |
| 4.8 Personal knowledge graph | **Works, opt-in** | Different from the blueprint: no decay, no "passed", never mastery | see above | Counsel |

### 4.3 Foundations and the older parts

| Feature | State | Limits | Evidence | Owner must |
| --- | --- | --- | --- | --- |
| AIR store, ops, inverses, undo, ledger hash chain, policy, grounding (`web/src/core`) | **Works** | Grounding runs in the browser; a changed program in the browser is not stopped | M1 to M5 commits; vitest | |
| Exam modes in the older app (practice, scribe, assessment) with T3/T4 refused | **Works** | A browser edited by the person is not stopped | `web/src/core/air` tests, parity fixtures | |
| Trust layer on the older server (`/v1`): signed tokens, append-only SQLite, SymPy checks | **Works** | Citations only; whoever controls the process or reads the signing key can forge; `/v1` knows no accounts | `test_trust_api.py`, `test_storage.py`, `test_tokens.py`, `test_verify.py`, `test_parity.py`; commit `4e588c1` | |
| Older Supabase migration `supabase/migrations/001_init.sql` | **Simulated**: PGlite (PostgreSQL 17.5 in WebAssembly) with a made-up `auth` schema | Never applied to any hosted database; **separate from** the `supabase/setup` scripts and `backend/migrations` the new API uses | `make sql-test` (122 checks per README) | Decide whether to keep it |
| Optional Claude reading (`/v1/parse`, and the AI reading of `/api/v1`) | **Experimental, never run on the real API** | Practice only, on request, maths only; no sign-in on `/v1/parse` (see `docs/deployment.md`, section 11) | `test_parse.py`; `ClaudePanel.test.tsx` (stand-ins) | Run it once with a key; decide whether to keep it |
| Offline app shell (service worker, `web/`) | **Works** in headless Edge | Not tried in other browsers; the sitting is not saved on closing | `web/src/pwa/` tests; README "Offline use" | |
| Music: MusicXML and MIDI export | **Works**, hand-written exporters | Never opened in a notation app | `musicExport.test.ts` | Open in a notation app |
| Braille, tactile graphics, sonification (blueprint 9) | **Not built** (my search: no code) | Blueprint marks them Proposed or Experimental | none | Decide if wanted |
| QR code on the answer script | **Not built** | The hash is printed in full instead | README (M9) | |
| Drawings inside exported files | **Not built** | Text descriptions and tables instead | `backend/README.md` | |
| Backups, monitoring, deployment | **Not done**: written plans only | | `docs/deployment.md` | The "do not go live until" list |
| Automated accessibility scanning (axe) | **Done once, not part of the tests** | axe-core 4.14.1, 2026-12-01, real backend, Chrome: 87 views (29 pages at 1280 px, 360 px and dark) with **no violations**; before the fixes 2017 contrast faults and 238 name faults. Pages in states the run did not reach (a live exam, dialogs, errors, the sign-in form, sign-up with Supabase set up) were not scanned. A tool finds only part of the barriers | `frontend/tests/contrast.test.ts` keeps the colours right | Add axe to each release |
| Human accessibility audit | **Not done** | | `docs/accessibility-audit-plan.md` | Run it |

## 5. What the tests cover, in short

Last full runs, 2026-12-01, Windows: backend **2259 passed, 0 failed** (18 min 37 s, PostgreSQL 16.15); frontend **681 passed, 0 failed**, types and
production build clean. The older `web/` tests were not run again that day.

- Frontend (`frontend/tests/*.test.ts(x)`, vitest with a fake browser): pages, API client, sign-in, conflicts, the guided demo, rate-limit messages.
  Plus scripts that drive a real headless Chrome against a stand-in server (`tests/support/browser-pass-*.mjs`): not part of the normal run.
- Backend (`backend/tests`, pytest): starts throwaway PostgreSQL 16 servers and removes them; the row-security attack list; real DOCX and PDF; the
  compiler against the seeded scripts; exams over HTTP with a fake clock. The README says the whole suite took 16 minutes alone, 24 with other work.
- Older app (`web/`, vitest): the compiler core and all five demos in every mode (README at M9 said 1171 tests; today's count is not re-checked here).
- Not tested by any of them: anything in section 2.

## 6. What you must do, in order of risk

1. Run the Supabase steps and send back the `hosted_check` output (`docs/deployment.md`, section 5).
2. Run the tests on Linux and build the container once.
3. Decide: compiler as a separate service; simulated polish for real students; whether `/v1` stays open.
4. Legal: consent texts, minors, privacy policy.
5. Accessibility audit with real screen readers and blind testers (`docs/accessibility-audit-plan.md`).
6. Tamil teacher review; a load test; a backup restore; an outside security test.
