# Documents in the frontend (M13)

What the signed-in pages do with `/api/v1/documents` (contract: `backend/README.md`, "Documents (M13)").

- **Client**: `lib/api/client.ts` (`api.documents.*`), types and answer checks in `lib/api/documents.ts`, error kinds in `lib/api/errors.ts`
  (`in_bin`, `not_in_bin`, `nothing_to_undo`, `nothing_to_redo`, `idempotency_key_reused`, `limit_reached` with `limit` and `max`, `stale_base` with
  `headVersion`). Nothing is logged: not the token, not a body. The API spells it `favourite`.
- **Idempotency** (`lib/api/intent.ts`): a key stands for one thing made. It is kept, with the first base version, while the answer is unknown
  (network, timeout, 5xx), so the same request is repeated; any real answer settles it, and the next identical request gets a new key. Kept in this
  tab's memory with the drafts, cleared on sign-out.
- **Writes to one document are serialised** (`lib/documents/use-document.ts`): each takes its base version from the document as it is when its turn
  comes. A 409 `stale_base` loads the current document, lists what changed, keeps the person's change, and applies it again only on request.
- **Library** (`lib/documents/use-library.ts`): answers for an older filter are dropped; pages are merged by id; only the favourite is optimistic
  (rolled back to the last confirmed value). Permanent delete exists only in the bin, behind a dialog that names the document.
- **Unsaved words** are kept in memory under the user's id (`lib/documents/use-stored-state.ts`, `lib/draft-store.ts`) and survive a session that ends;
  closing the tab or following an in-app link asks first (`components/scribe/leave-guard.tsx`).
- **Not available yet, and said so**: sharing, insights, activity (M15A made export, oral defence and the knowledge graph real: see the last section). The one page that still shows an example, the examination, keeps the
  "Sample data" notice (`isConnectedPath` in `components/scribe/app-shell.tsx`).

## HTTP 404 for an unknown document

`/app/document/[id]` is a client page: the document is fetched in the browser with the person's token, so the server cannot know whether it exists and
answers 200 for any id. The page shows "Document not found" itself, the same words for an id that is unknown, misspelt, deleted or another user's
(the API gives 404 `not_found` for all four). An id that is not a lower-case UUID never reaches the API. `not-found.tsx` stays for the framework's own
fallback. A real 404 status would need the server to hold the token (cookies), which this build deliberately does not do.

# The compiler in the frontend (M14)

Contract: `backend/README.md`, "Compiler (M14)". **Every type of the contract, and the check of every answer, is in `lib/api/compiler.ts`** (nowhere else).
The stand-in for tests and the browser pass is `tests/support/documents-stub.ts` (its compiler part is *scripted*: a test says what the engine said;
it never decides what a sentence means, and every choice the contract leaves open is marked `ASSUMPTION A1..A5` there).

- **Client**: `api.compiler.*` in `lib/api/client.ts`. New error kinds in `lib/api/errors.ts`: `compiler_unavailable` (with `compilerReason`), `command_refused`
  (`refusal`, `detail`), `confirmation_needed` (`say`), `ai_unavailable`; a 409 with `confirmation_needed` is told from `stale_base` by its code. Words for
  them: `lib/documents/messages.ts` (`engineReason`, `errorWords`).
- **State**: `lib/documents/use-compiler.ts` holds GET /compiler, the compilation, the transformations, and every call. Each call goes through the document's
  serialised `write` (M13: base version, conflict list, "apply again"), and the ones that make something carry an Idempotency-Key kept while the answer
  is unknown (`keyed`). A command that needs confirmation is repeated with a NEW key and `confirm: true`. After a refusal or any error the text stays in its box
  (it is a draft under the user's id, like words).
- **Compile is one synchronous call.** The page says it is working (a live region), disables the button, shows no stage (the contract's `stages` is always
  empty), and leaving the page aborts the wait (the server may still finish). 503 reasons are put in plain words; the words are kept; "Try again" repeats.
- **Verdicts** (`components/scribe/verdict.tsx`): word + icon + border, never colour alone. "Verified" only for `verdict: "verified"`, and never for an AI's object (T4 or maker
  `ai_proposal`): if the server ever sent that pair it is shown as not checked. Checks are named in words (`lib/compiler/words.ts`); `where` links move focus to the object.
- **Speech**: `GET .../speech?level=` then `speechSynthesis` on a click only, the rate from the preferences, the same text always visible, a Stop button. Speech
  recognition (Web Speech API) only if the browser has it, only after a click and a dialog saying that audio may leave the device; it puts text in the box and never sends it.
- **AI reading**: only when GET /compiler says `ai.available`; a dialog each time says what is sent; the result is held and labelled as an AI's. Otherwise the reason is shown.
- **Keyboard**: Alt+Up / Alt+Down (and buttons) move between questions and objects (`data-nav`); "Where am I" says where.
- **Languages**: English everywhere; Tamil in mathematics and physics documents; nothing is translated (`LANGUAGE_SUPPORT` in `lib/compiler/words.ts`).
- **Headless pass**: `node tests/support/stub-server.mjs <port> <origin>` and `node tests/support/browser-pass.mjs <app port> <debug port> <out dir>` against a build made with
  `NEXT_PUBLIC_SCRIBE_API_URL` and `NEXT_PUBLIC_SCRIBE_DEV_AUTH=1`.

## Measured on the real service (backend 28ad787)

The scripted stub was corrected where the real service differed: `validate` bumps `version` (no history step); a copy is not compiled (`compiled` and `current` false) and keeps the lock;
a replayed key answers 200 with empty `changed`/`rechecked` (A2, confirmed); compile makes a history step (`can_undo` true afterwards, A1 confirmed); `Document.words` stay as in M13 (A3 confirmed).
Real shapes worth knowing: checker ids come as families (`cas.*`, `fbd.*`, `graph.*`, `music.*`, `code.*`, `writing.*`); a check's `where` always names the object itself (the page does not offer it as a place);
`where.part` values are opaque ids (`e3`, `s3`, `stmt/s5`, `test/a6`, `avartana1`, `tala`) that no rendered element carries, so a part link shows the part and moves focus to its object;
accepting a held change turns `polish-sN` into `applied-sN` and makes a T3 change on the same sentence `stale`; a word whose engine sentence is "I could not read that" still has state `read`, so the page adds "Needs your review" where objects made from it need review;
"delete line 6" on a code object asks for confirmation; "read ..." commands are refused as `no_change`; with no AI key `POST .../ai` answers 503 `ai_unavailable` before it looks for the document.

# Subjects, templates, search, voice and the landing page (truthful pages)

Only the existing API is used. What each page says comes from one place, `lib/subjects.ts` (the README's table of readers, the examples, the templates).

- **Subject pages** (`components/scribe/subject-workspaces.tsx`): what SCRIBE reads, makes and does not read; the person's own documents of that subject (`GET /documents?subject=&sort=updated&bin=false`, with a link to `/app/documents?subject=`);
  `GET /compiler` says whether this server has a reader for it. The example is real words from `backend/compiler/golden.json` (the first dictation of one seeded script), labelled "Example, not computed", with the answer the compiler gave
  in its tests labelled as recorded. Chemistry, biology, geography and engineering have no reader and so no example. `tests/subjects.test.tsx` fails when a copy differs from `golden.json` (it skips when that file is absent).
- **Opening the create form** (`/app/create?subject=`, `?example=1`, `?template=<id>`): only known ids are read; the address is cleaned at once; nothing is created. An example fills subject, title and words, and never replaces words already in the box without asking.
  A template fills subject and a suggested title and shows its questions beside the form: they are not put in the words, and are not sent or stored.
- **Templates** are for the five subjects with a reader and promise only what the reader does.
- **Command palette** (`command-palette.tsx`, Ctrl or Cmd + K, or the Search button): pages, subject pages, Sign out, and the person's documents by title (`q`, 2 or more characters, after 300 ms, the earlier request aborted, a stale answer never shown).
  cmdk gives the combobox/listbox/option roles with its own filter off; a small observer keeps `aria-activedescendant` on the selected option from the start (cmdk names it only after the first arrow key). The pages that are still examples say so in their names.
- **Voice** (`dictation.tsx`): the browser's own speech recognition, after a click and the notice, text into the box, never sent or saved by the control; where the browser has none it says so. Used in create, and on the example oral defence and examination pages.
  The old simulator is gone (it was never used by `/demo`).
- **Shell**: no sample undo, redo, history, sharing or export preview; Share is shown as not available. (M15A: Export exports the open document, and says to open one on other pages; the "Sample data" strip is now only on the examination page, and the samples that remain are in `lib/sample-data.ts`.)
- **Languages**: the six the API stores. Each option says whether the chosen subject reads it (`languageOption`); `LANGUAGE_SUPPORT` is unchanged.
- **Headless pass**: `node tests/support/browser-pass-pages.mjs <stub port> <app port> <chrome port> <out dir>` (starts and stops the stub and the app; the build needs `NEXT_PUBLIC_SCRIBE_API_URL` and `NEXT_PUBLIC_SCRIBE_DEV_AUTH=1`).

# Export, oral defence, the knowledge graph and leaving (M15A)

Contract: `backend/README.md`, "Exports, oral defence, knowledge graph, leaving (M15A)". Types and answer checks: `lib/api/practice.ts` (one file); calls: `api.exports`, `api.defence`, `api.knowledge`, `api.account` in `lib/api/client.ts`.
The stand-in for tests and the headless pass is `tests/support/practice-stub.ts`, in its own part (assumptions B1 to B7 in its header).

- **Files** (`api.request(..., { file: true })`): bytes and the readable headers only. The token goes in the `Authorization` header, never in an address. `lib/files.ts` saves through one replaceable `saver` (a Blob of type
  `application/octet-stream`, `<a download>`, URL revoked after 10 s), gives the file a safe name (`safeFilename`), and checks `X-Content-SHA256` when the header can be read. Nothing is kept in the browser.
- **Export** (`components/scribe/export-panel.tsx`): on the document page, and the shell's Export button opens it for the open document (the page registers the document with `export-target.tsx`). It says what the
  file states and leaves out before it is made, shows progress in words (a spoken update every 10 seconds, the server stops at 50), can be cancelled (the server may still finish; nothing is stored), and says
  each refusal in words (unparseable equations name how many objects, unavailable tools, timeouts, limits).
- **429** (`ApiError.kind === "rate_limited"`): `retryAfter` is read from `Retry-After`, else the body, clamped to 1 to 86400 seconds. Every message made by `errorWords` and by `ApiError.message` says the wait in words and that
  nothing was changed. Nothing retries by itself (the client has no automatic retry for any status). `components/scribe/problem.tsx` counts the wait down for the eye, keeps its Try again button off until it is over, and announces
  the end once. Forms keep what was typed.
- **Oral defence** (`oral-defence.tsx`, `defence-session.tsx`): Experimental, with the service's own label. No score, percentage or pass or fail, and no colour of a grade (found and not found differ by words and an icon).
  Feedback is shown as the service gives it, quoting the student. Answers are sent exactly as typed, by a button only; the microphone only fills the box. Unsent words are kept in this tab's memory under the person's id and
  the session's (a session that ended loses nothing; an explicit sign-out drops them). Keeping an answer as evidence is an explicit choice, per answer.
- **Knowledge graph** (`knowledge-graph.tsx`, `graph-concept.tsx`, `graph-map.tsx`, `lib/graph.ts`): off until a yes to the notice (shown exactly, with its version; a changed notice decides nothing). `knowledge_graph_visible`
  is not consent and is not used. The map (React Flow) and the list are equals; the list has every action and works from the keyboard. States are words, a mark and a shape (circle, square, diamond), with what each does not mean.
- **Your data** (`your-data.tsx`): the ZIP in parts (named by the page, `scribe-my-data-part-N.zip`; `about.json` is read with `readAbout` in `lib/files.ts` to know whether there is a next part). Closing the account needs a
  tick and the typed words, sends `data_exported: true` only after the tick, then signs out with reason `closed`; the page after it, `/account-closed`, is outside `/app`.
