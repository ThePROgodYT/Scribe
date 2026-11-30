# M11 status

M1-M10 are built and committed. M11 has four parts, all built:

| Part | What | Where | Verified how |
| --- | --- | --- | --- |
| A Signed sittings | The web exam flow on the M10 backend: opt-in per sitting, outbox, server-first examiner actions, signed record checked in the browser. The unsigned offline path is the default | `web/src/core/exam/signed/`, README "Signed sittings" | Unit, UI, an opt-in end-to-end test on a real server, one headless Edge run |
| B Service worker | Offline app shell: hand-written worker, precache, icons, status line. No `/v1` traffic is cached | `web/src/pwa/`, `web/pwa-plugin.ts`, README | Unit and build tests; see README |
| C Speak-to-Edit audit | 33 command classes x 5 subjects x 3 modes (495 cells) | `web/src/demos/speakToEdit.test.ts` | The matrix, plus the signed-sitting run |
| D Claude parse path | "Ask Claude to read this": optional, maths, practice only, on request, Experimental | `backend/app/parse/`, `web/src/core/reading.ts`, `web/src/ui/claudeReading.ts`, both READMEs | Stand-in client; the real SDK over a stand-in transport. **Never run against the real API** |

## Decisions made

- **Sync (A):** a signed sitting is mirrored as it happens. An offline bundle is not imported; it stays unsigned.
- **Grounding (A):** the server checks citations, not full grounding. `withheld: []` in the record means "not determined by the server".
- **Claude (D):** T4 ops by `ai_proposal`, whatever the reading. The policy table is unchanged (`content_proposals`, practice only). The page confirms before
  sending. The service also refuses while a sitting is live or paused in its records. Refusal fallback is on (beta); no spans are claimed.

- **Layer A (after D):** every entry holds the input exactly as received (prefix, case, spaces, punctuation). `entryBody` in `web/src/core/edit.ts` is the one
  place that reads what a command or an answer says. Older records hold the body alone and still verify (`web/src/core/layerA.test.ts`).

## Open decisions for the owner

1. **The Claude refusal fallback (beta) is on:** two lines in `backend/app/parse/claude.py` (`betas` and `fallbacks` in the request). Keep it, or delete both.
2. **One live or paused sitting blocks `/v1/parse` service-wide,** for everyone who uses that service.
3. **A real-key run is needed** before anything is claimed about the Claude readings.

## Remaining gaps

- **Claude (D):** quality, latency, cost and whether the API accepts the request are unknown until it is run with a key. A picked reading is a standalone
  equation, outside any derivation. In exam modes it is withheld together with the words it replaced (they stay in Layer A).
- **Signed sittings:** one cannot be rejoined after the page closes; a question out of step stays so; no re-compilation on the server.
- **Verdict disagreement:** the server is stricter in places (sqrt(x^2) = x is Conflict there, Consistent in the client). The page does not call the SymPy checks.
- **Dimension checker:** TypeScript compares exponents to 1e-9, Python exactly. Only zeros written as such fit any unit (`v = sin 0` is still a Conflict).
- **Examiner authority:** whoever holds `SCRIBE_EXAMINER_SECRET`; no accounts.
- **Postgres `append_op`:** a signed-in candidate can call it directly, bypassing the gateway's citation check (mode, exam window, chain and the T3/T4 guard still hold).
- **Never run:** real Supabase, the Unix paths (rlimit, 0600 key file), the real Anthropic API.
- A candidate could open a practice document in another window; only a locked-down device prevents that.
- No QR code on the answer script.
