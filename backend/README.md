# SCRIBE backend

FastAPI service with three parts:

- **Exports (M9):** turns an `ExportDoc` into a real `.docx` (Word equations, OMML) or a `.pdf`.
- **Trust layer (M10):** hash-chained storage, exam sessions with signed policy tokens, the op validator, and SymPy checks.
  The exam pages use it for **signed sittings** (M11 part A; main README). An unsigned sitting still runs offline and calls nothing.

- **Claude parse path (M11 part D):** optional, off without a key, practice mode only. **Never run against the real API.**

Pandoc (bundled by `pypandoc_binary`) builds the DOCX and the Typst source; the `typst` PyPI package
compiles the PDF. Nothing else is needed on the machine.

## Setup

From the repo root (Windows and Unix):

    make backend-setup        # creates backend/.venv and installs backend/requirements.txt
    make backend              # http://127.0.0.1:8000
    make test                 # web + backend tests (make backend-test for backend only)
    make sql-test             # optional: the Supabase migration on an in-process Postgres

Without make:

    cd backend
    python -m venv .venv
    .venv/Scripts/python -m pip install -r requirements.txt     # Windows (use .venv/bin/python on Unix)
    .venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
    .venv/Scripts/python -m pytest -q

Always bind to `127.0.0.1`, and run **one** process: a second worker would keep a second exam clock. There is no TLS and no
rate limit. Interactive API docs: http://127.0.0.1:8000/docs

### Environment

| Variable | Meaning |
| --- | --- |
| `SCRIBE_EXAMINER_SECRET` | The examiner's authority, 16 characters or more. **Unset or shorter: every examiner action is refused.** |
| `SCRIBE_SIGNING_KEY` | Base64 of a 32-byte Ed25519 seed. Wins over the file. Malformed: every exam call is refused. |
| `SCRIBE_SIGNING_KEY_FILE` | Default `backend/.scribe/signing_key` (git-ignored). Made on first use, with a warning that it is a development key. |
| `SCRIBE_DB_PATH` | Default `backend/.scribe/scribe.db` (git-ignored). |
| `SCRIBE_TOKEN_TTL_MINUTES` | Token lifetime, default 720, at most 1440. |
| `SCRIBE_CHECKER_BUDGET_MS` | Checker budget. Can only be lowered from 2000. |
| `SCRIBE_MAX_API_BYTES` | Body limit of every call but `/v1/exports` (1 MB). |
| `SCRIBE_CORS_ORIGINS` | Comma list; default only `http://localhost:5173` and `http://localhost:4173`. |
| `ANTHROPIC_API_KEY` | Turns on `POST /v1/parse`. Unset: it answers 503, and nothing else changes. No other Anthropic credential is used. |
| `SCRIBE_CLAUDE_MODEL` | Default `claude-opus-5-5`. Another model must support structured outputs and `effort`. |
| `SCRIBE_CLAUDE_TIMEOUT_S` | The whole wait for Claude, default 30, at most 60. |
| `SCRIBE_MAX_PARSE_BYTES` | Body limit of `/v1/parse` (8 KB). |
| `SCRIBE_MAX_*`, `SCRIBE_PANDOC_TIMEOUT`, `SCRIBE_TYPST_TIMEOUT` | Export limits, below. |

## Claude parse path (optional)

`POST /v1/parse` `{mode: "practice", text (1000 characters), lang?, document_id?}` asks Claude how to read one spoken-maths utterance that the page's
parser could not. `GET /v1/parse` says whether it could (`available`, `reason`), so that a page need not send words to find out. Code: `app/parse/`.

- **Never in an exam.** Refused before any call, with `policy_forbidden`: any `mode` but exactly `"practice"`; any `X-Scribe-Policy` or `X-Scribe-Examiner`
  header, even empty; a `document_id` of an exam; and, whatever the request says, while a sitting is live or paused in this service's records (a live one whose
  time is up does not count; a sitting left paused blocks the endpoint until the examiner resumes it and it ends). A practice `document_id` needs its key.
- **Request:** the official `anthropic` SDK (pinned), structured output (`output_config.format`), effort `low`, no retries, no tracing, SDK logging silenced, address fixed to
  api.anthropic.com. Claude's safety refusals fall back once, server side, to the model Anthropic recommends (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`);
  `model` in the answer is the one that served it. The words are JSON data in the user turn. Two calls at a time; a third gets 503 `busy`.
- **Answer:** Claude returns flat node lists (id, parent, slot, order, kind, value). `tree.py` rebuilds each with strict Pydantic models and then
  `trust/mathast.py`: one root, no cycle, orphan or repeated id, exact slots, limits, known kinds, plain decimals. A bad one is dropped and counted in `dropped` by reason.
  At most 3, no two identical. Every answer says `transform: "T4"`, `actor: "ai_proposal"`, `verdict: "unchecked"`. `provenance: "whole_utterance"`: no
  spans are claimed, because a model's word for which words a node came from is not reliable.
- **Errors:** `ai_unavailable` with `reason` `no_api_key`, `sdk_missing`, `key_refused`, `rate_limited`, `overloaded`, `network` (503), `timeout` (504), `request_refused`,
  `provider_error` (502); `unparseable` (422) with `refusal`, `max_tokens`, `stopped_early`, `bad_output`, `no_valid_candidates`. None quotes the words or the key.
- **Privacy:** nothing is logged or stored here. The words go to Anthropic under the account of the key.
- **Real vs stubbed:** the code is complete; every test uses a stand-in client, or the real SDK over a stand-in transport (so the SDK accepts the request, which is not to say the API
  does). **It was never run against the real API.** The browser closing its connection does not stop a call that was made.

## Trust layer

### Who may do what

| Authority | How it is shown | What it allows |
| --- | --- | --- |
| Examiner secret | `X-Scribe-Examiner` | Create a session; issue (and so replace) a token for one session |
| Examiner token | `X-Scribe-Policy`, role `examiner` | Edit and approve the paper, start, pause, resume, extend, sign off, read the audit and the record |
| Candidate token | `X-Scribe-Policy`, role `candidate` | Dictate, apply ops, undo, integrity events, submit (two steps) |
| Document key | `X-Scribe-Document-Key` | One practice document. Only its hash is stored |

This is a prototype decision: the examiner is whoever holds the secret. There are no accounts, and the examiner's name is
recorded as typed. A candidate token cannot approve, extend, change the mode, sign off or obtain another token.

The token is `v1.<claims>.<Ed25519 signature>` with exact claims (`kid, jti, sid, role, mode, caps, cand, comp, iat, exp`).
**Every** exam call re-checks the signature, key id, session, role, mode and capabilities, expiry, that the server issued it, and
revocation. One check failing, a missing or repeated header, or an unknown claim: refused, and nothing is written. A token
never sets the mode; it only has to agree with the stored one. Issuing a token revokes the earlier one of that role. Submission
closes the candidate's tokens for good. `reason` in the problem body says which check failed.

### Endpoints

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /v1/keys` | anyone | Public key. Pin it out of band: a key fetched from the server it vouches for proves little |
| `POST /v1/documents` | anyone | `{mode: "practice"}` only; returns the document key once |
| `GET /v1/documents/{id}?at_seq=` | key or token | Materialised document at the head or an earlier op |
| `GET /v1/documents/{id}/audit` | key or token | Ledger, ops, heads and what does not verify |
| `POST /v1/documents/{id}/utterances` | key or candidate | `{text, client_seq, input_layer?, input_source?, kind?}` → 202. Same `client_seq` again: same answer |
| `POST /v1/documents/{id}/ops` | key or candidate | `{base_seq, ops[]}` + `Idempotency-Key`. One group, atomic |
| `POST /v1/documents/{id}/undo` | key or candidate | `{base_seq, count}` + `Idempotency-Key`. Appends inverses |
| `POST /v1/documents/{id}/verify` | key | Practice only. In an exam: `policy_forbidden` for everyone |
| `POST /v1/exam-sessions` | secret | Creates a draft; returns the examiner token |
| `POST /v1/exam-sessions/{id}/tokens` | secret | `{role}` |
| `GET /v1/exam-sessions/{id}` | token | A candidate sees no question before the start |
| `PATCH /v1/exam-sessions/{id}/paper` | examiner | Not the mode: it is fixed at creation |
| `POST .../questions`, `PATCH .../questions/{q}`, `POST .../questions/{q}:remove`, `:approve` | examiner | Editing revokes the approval |
| `POST .../{id}:start` `:pause` `:resume` `:extend` `:sign-off` | examiner | |
| `POST .../{id}:submit` | candidate | `{step: "request" | "confirm" | "cancel"}`. Nothing else ever submits |
| `POST .../{id}/integrity` | candidate | focus, network, input source |
| `GET .../{id}/audit` | examiner | Session log, heads, what does not verify |
| `GET .../{id}/bundle` | examiner | After submission: the whole record with a signed digest |

**Left out on purpose** (blueprint §14 lists them; here they would be stubs): the WebSocket stream, `/speech/sessions`,
`/commands`, `/diff`, `/proposals`, `/validate` and `/conflicts` (the client has them), `/clarifications`, `/nodes/.../speak`,
`/defence`, `/me/*`, `/exams` with paper upload and OCR, `/report` (the client builds the report from the record), and
`/documents/.../exports` (use `POST /v1/exports`). Redo has no endpoint; a client sends the ops again (the web page sends undo and redo as ordinary op groups). JWT accounts
and document deletion are not built.

### Errors

RFC 9457 problem+json. `policy_forbidden` (403, with `reason`), `stale_base` (409, with `head_seq`), `ambiguous_reference` (422,
an unknown question id, as in the client), `session_closed` (423, with `state` and, for words, `words_kept`), `validation_error`
(422), `payload_too_large` (413), `not_found` (404), `busy` (503), `internal_error` (500). `checker_timeout` is inside a 200 from
`verify`, with the verdict `unchecked`. `unparseable` comes only from exports: this layer parses no dictation. The client's
`ungrounded` is `policy_forbidden` with `reason: "ungrounded"`. Error texts name fields, never quote student content.

### What is enforced, and where

1. **Op validator** (`trust/policy.py`): the same matrix and rules as `policy.ts`, checked against 1260 generated cases.
2. **Citation check** (`trust/citations.py`), exam documents only: cited ledger entries exist, spans are inside them (UTF-16, as in
   JavaScript), labels, actors, settable attributes and the node envelope are legal. **This is not the grounding check.** The server
   has no compiler, so it does not establish that the content is what the words compile to, that spoken names, role,
   confidence, amber or language are right, that a T0/T1 label is true, or that the ledger holds what was really said.
   Every write says so (`citation_check.full_grounding: false`), and so does the signed record. The client's check still has to run.
3. **SQLite triggers** (`trust/schema.sql`): append-only ledger, ops, session log, tokens, revocations and idempotency records; only
   the next link of a chain is accepted (so `INSERT OR REPLACE` and upserts fail too); T3/T4 (and T2, AI proposals, and those classes
   inside the node or the inverse) are refused in exam documents; nothing is written outside a live session; the mode, the
   paper of a started exam and a signed-off session cannot change. Tested with raw SQL.
4. **Verdicts:** an inserted node's `validation` is replaced by "unchecked" in every mode, and no op can set it.

Limits of this: whoever can write the database file can drop a trigger. The hash chain then shows the edit; a rebuilt chain is
shown by the signed receipt or record from sign-off, if one was kept elsewhere. Whoever can read the signing key can forge tokens
and records. A practice document has no owner, so the server cannot tell that a candidate in an exam is using one in another window:
exam credentials are refused on practice calls, but only a locked-down device prevents the rest.

### Exam clock

Port of `session.ts`; three scripted sittings give the same states, times, refusals and session-log hashes as the TypeScript. Times
are the server's. Time running out closes input and submits nothing. Refused words are kept in the session log, outside the answer,
until sign-off seals it. The monotonic count stops while the server is down and carries on afterwards, so a crash never costs the
candidate time; the `clock_drift` entry records the gap. What happened before a refusal (time running out, say) is stored even though
the call is refused.

### SymPy checks

`verify` takes a typed JSON tree shaped like `web/src/core/math/ast.ts`. Nothing is ever parsed from a string.

- `derivative_equals_integrand {result, integrand, variable}`, `equivalent {a, b}`, `dimensions {expr, units: {name: {M, L, T}}}`
  (the last uses exact fractions, not SymPy).
- **Verified** only when exact rewriting reaches zero. Agreement at test points (30 digits) is **Consistent** at most. A numeric
  difference is **Conflict** and names the point. An expression without a real value (division by zero, √−1) is **Unchecked**.
- Every answer lists its assumptions: real symbols, `e` and `pi` constants, equality only where both sides are defined (so a common
  factor may be cancelled), decimals as written, other symbols independent of the variable, the constant of integration not checked.
  Indefinite integrals are kept opaque, because evaluating one drops its constant. Equations are Verified only when they differ by
  moving terms and a constant factor; otherwise Unchecked, never Conflict.
- Dimensions: a zero written as such (`0`, `-0`, `0 m`, `0 / t`, `0 + 0`) fits any unit, on either side and in any sum. Nothing else is
  treated as zero: not `1 - 1`, `x - x`, `sin 0` or a symbol. The other factors are still checked, and division by such a zero, `0^0` and
  `ln 0` are Unchecked. The client has the same rule (`fixtures/parity/dimensions.json`).
- Limits: 400 nodes, depth 40, 100 arguments, numbers up to 1e15, exponents up to 100, total degree 400, constants up to 2048 bits.
- Each check runs in a worker process (memory-limited) with a hard 2 s budget. Over budget: the process is killed, and the verdict is
  Unchecked with `checker_timeout`. Starting a worker (about 1 s, first use) is not counted in the budget.
- The server can be stricter than the client: √(x²) = x is a Conflict here (x < 0 is tested) and Consistent in the browser.

### Parity fixtures

`fixtures/parity/*.json` (canonical JSON, chains, policy, citations, exam, dimensions) are generated by `web/src/core/air/parity.test.ts` and checked by both
vitest and pytest. After an intended core change: `cd web && npx vitest run parity -u`, then make the Python follow.
`server_record.json` goes the other way: pytest makes it (`SCRIBE_UPDATE_FIXTURES=1`) and
`web/src/core/exam/serverRecord.test.ts` rebuilds and verifies the answer bundle and the Ed25519 signature from it.

### Supabase migration

`supabase/migrations/001_init.sql` follows blueprint §13 with append-only and chain triggers (Postgres recomputes every hash), the exam
guard, RLS on every table and two `security definer` append functions. Differences from the blueprint listing are in its header. It has
**not been applied to any Supabase or hosted database**. `make sql-test` runs it on PGlite (Postgres 17.5 compiled to WebAssembly) with a
stand-in `auth` schema and roles: 122 checks. Not exercised: real Supabase auth and PostgREST, and locking between concurrent connections.
The service has no Postgres implementation of its repository.

### Other known limits

- Chains made offline by a client cannot be uploaded: the server writes its own chain with its own times. The page mirrors a signed sitting call by call
  instead, and words that arrive after closing go to the late record.
- An inserted object must equal its declared `original`, except in an exact undo of a deletion (same content, same label as the undo of the top group): an edited
  object that was deleted differs from its `original` by edits that are already in the log. The client's undo never checked this; the server used to refuse it.
- `undo` recognises undo and redo groups by content and label, as the client's report does, so an op labelled and shaped exactly like an
  undo counts as one.
- Question numbers are compared without the client's number words ("two" and "2" count as different here; the page refuses such a pair before sending it).
- A document is replayed from its log on every write; limits are 20,000 ops and 5,000 objects.
- Submission records `withheld: []`, because the server cannot run the grounding rules that decide what is withheld.
- The session log of a sitting grows with refused attempts (limit 20,000 entries; timing and submission are never blocked by it).

## Exports

- `GET /v1/health` reports the pandoc and typst versions.
- `POST /v1/exports` with `{"format": "docx" | "pdf", "doc": ExportDoc}` returns the file bytes with
  `Content-Type`, `Content-Disposition` and `X-Content-SHA256` (hex SHA-256 of the body).
- Codes: `unparseable` (422, a math block cannot become an equation; names the block),
  `validation_error` (422), `invalid_image` (422), `svg_not_supported` (422), `unsupported_glyphs` (422,
  PDF only), `unsafe_content` (422), `payload_too_large` (413), `export_timeout` (504), `busy` (503),
  `export_failed` (500).

### Limits (defaults)

Request body 12 MB; 2000 blocks; 2000 inlines per paragraph; 500 list items; 500 table rows and
20 columns; 1,000,000 characters of text; 5000 characters of TeX per equation; 20 images, each at most
4 MB decoded, 8000 px per side, 25 MP. Pandoc 20 s, Typst 30 s, 4 concurrent exports. Unknown fields
are rejected.

### Behaviour and safety

- The Pandoc JSON AST is built directly from the validated blocks. Student text becomes `Str`, `Code`
  or `Math` payloads only: never markup, never raw blocks. Pandoc runs with `--sandbox`; DOCX images
  are passed as validated `data:` URIs, PDF images as files we write into an otherwise empty temp dir
  that is also the Typst root.
- Images: PNG only (signature, IHDR checksum, dimensions, IEND). SVG alone is rejected; send
  `png_base64` (the browser rasterises). When both are present the PNG is used and the SVG is ignored.
- Maths must convert. If Pandoc falls back to literal TeX the export fails with `unparseable` naming the
  block, instead of shipping text that merely looks like maths. DOCX is also checked for `<m:oMath>`.
- No smart typography: quotes, `--`, `...`, `-?` and line-start markers (`- `, `= `, `1. `) are kept as
  typed. Only `\r\n` is normalised to `\n`.
- No document content in logs or error responses.

### Known limits

- PDF fonts come from the machine. Tamil and Hindi render with system fonts (Nirmala UI on Windows,
  Noto on Linux; install `fonts-noto` there). Missing glyphs are detected from font cmap tables and
  fail with `unsupported_glyphs`; characters in Latin/Greek/Cyrillic/punctuation/maths-operator ranges
  are assumed covered and not checked, and shaping quality is not verified. The check does not apply to
  DOCX (Word substitutes fonts).
- PDF is tagged with title, language and image alt text, but PDF/UA conformance is not claimed (Typst
  would require alt text on every equation). `alt` on math blocks is accepted but not yet embedded.
- Text extraction from PDFs of Indic scripts is lossy by nature (glyph based); visual output is correct.
