# M11 handoff (planned, not started)

M1-M10 are built and committed. At M10: 1181 vitest, 635 pytest, 122 PGlite migration checks.

## Scope, from docs/build-spec.md

1. Wire the web exam flow to the M10 backend (`backend/README.md`). The offline path must keep working.
2. Optional Claude parse path (ANTHROPIC_API_KEY): flat node list with parent ids, rebuilt and validated with
   Pydantic, top 3 candidates. Never used in scribe or assessment mode. The app must work fully without a key.
3. PWA service worker: there is a manifest but no offline caching.
4. Audit M3 (Speak-to-Edit) against the spec; README says "Core built".

## Decisions to make first

- **Sync:** the server writes its own chain with its own timestamps, so a client's offline chain cannot be
  uploaded. Is a signed sitting online-only, or is there a separate import of an offline bundle (marked unsigned)?
- **`withheld: []`** in the server record means "not determined by the server", not "nothing was withheld".
- **Verdict disagreement:** the server is stricter in places (sqrt(x^2) = x is Conflict there, Consistent in the client).
- **Examiner authority:** whoever holds SCRIBE_EXAMINER_SECRET; no accounts.
- **Postgres `append_op`:** a signed-in candidate can call it directly, bypassing the gateway's citation check
  (mode, exam window, chain and the T3/T4 guard still hold).

## Known gaps

- Never run: real Supabase, the Unix paths (rlimit, 0600 key file), the new Makefile target through make.
- Dimension checker: TypeScript compares exponents to 1e-9, Python exactly. Only zeros written as such fit any
  unit (`v = sin 0` is still a Conflict).
- A candidate could open a practice document in another window; only a locked-down device prevents that.
