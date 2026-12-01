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
- **Not available yet, and said so**: compiling (M14), export, sharing, knowledge graph, insights, activity. Pages that still show examples keep the
  "Sample data" notice (`isConnectedPath` in `components/scribe/app-shell.tsx`).

## HTTP 404 for an unknown document

`/app/document/[id]` is a client page: the document is fetched in the browser with the person's token, so the server cannot know whether it exists and
answers 200 for any id. The page shows "Document not found" itself, the same words for an id that is unknown, misspelt, deleted or another user's
(the API gives 404 `not_found` for all four). An id that is not a lower-case UUID never reaches the API. `not-found.tsx` stays for the framework's own
fallback. A real 404 status would need the server to hold the token (cookies), which this build deliberately does not do.
