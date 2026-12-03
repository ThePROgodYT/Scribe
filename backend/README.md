# SCRIBE backend

FastAPI service with four parts:

- **Exports (M9):** turns an `ExportDoc` into a real `.docx` (Word equations, OMML) or a `.pdf`.
- **Trust layer (M10):** hash-chained storage, exam sessions with signed policy tokens, the op validator, and SymPy checks.
  The exam pages use it for **signed sittings** (M11 part A; main README). An unsigned sitting still runs offline and calls nothing.

- **Claude parse path (M11 part D):** optional, off without a key, practice mode only. **Never run against the real API.**
- **Accounts, documents, the compiler, exports, oral defence and the knowledge graph (M12-M15A):** `/api/v1` on PostgreSQL, off without a database. **Never run on Supabase or any hosted database:** only on a local simulation of Supabase's roles.

Pandoc (bundled by `pypandoc_binary`) builds the DOCX and the Typst source; the `typst` PyPI package
compiles the PDF. Nothing else is needed on the machine, but Node (24 is tested; 22.13 is the oldest with `--permission`) for the compiler of `/api/v1`.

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

Always bind to `127.0.0.1`, and run **one** process: a second worker would keep a second exam clock. There is no TLS, and
a rate limit only in `/api/v1`. Interactive API docs: http://127.0.0.1:8000/docs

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
| `ANTHROPIC_API_KEY` | Turns on `POST /v1/parse`, and the AI reading of `/api/v1`. Also read from `backend/.env`. Unset: they answer 503, and nothing else changes. No other Anthropic credential is used. |
| `SCRIBE_CLAUDE_MODEL` | Default `claude-opus-5-5`. Another model must support structured outputs and `effort`. |
| `SCRIBE_CLAUDE_TIMEOUT_S` | The whole wait for Claude, default 30, at most 60. |
| `SCRIBE_MAX_PARSE_BYTES` | Body limit of `/v1/parse` (8 KB). |
| `SCRIBE_MAX_*`, `SCRIBE_PANDOC_TIMEOUT`, `SCRIBE_TYPST_TIMEOUT` | Export limits, below. |

The variables of `/api/v1` are in the next section. They are also read from `backend/.env`, and so is `ANTHROPIC_API_KEY` (M14): for `/api/v1` and for `/v1/parse`, the environment first (an empty value there turns it off), `SCRIBE_ENV_FILE`
naming another file or none. The other variables above come from the environment only. Nothing else of `/v1` changed.

## Accounts and documents (`/api/v1`, M12 and M13)

Code: `app/api_v1/`, migrations in `migrations/`. `/v1`, its SQLite file and its rules are untouched, and work the same with or without this.

### Setup on this machine

    cd backend
    .venv/Scripts/python -m pip install -r requirements.txt
    .venv/Scripts/python -m devtools.localpg      # PostgreSQL 16 on 127.0.0.1:54330 until Ctrl+C: five roles, database, migrations, and a backend/.env

It uses the PostgreSQL executables of the pinned `pixeltable-pgserver` wheel, with its data in `backend/.scribe/pg`; no service is installed. (`SCRIBE_LOCAL_PG=18` uses 18 instead; a data
directory of another version is refused and left alone.) To try the API, remove the `#` from the last two lines of the new `.env` (development sign-in) and start the service. A `backend/.env` that is already there is neither read nor
changed: the variables to add are printed. With another PostgreSQL on this machine (14 or newer; 16 is tested):

    SCRIBE_DB_ADMIN_URL=postgresql://postgres:...@127.0.0.1/postgres python -m app.api_v1.bootstrap   # once, and again after an update: the five roles and the database
    python -m app.api_v1.migrate upgrade                                                              # or: downgrade REVISION, revisions

| Variable | Meaning |
| --- | --- |
| `SCRIBE_DATABASE_URL` | Role `scribe_app`. **Unset: every `/api/v1` call answers 503 `not_configured`.** Another machine needs `sslmode=verify-full` or `verify-ca` (and `sslrootcert=` with the full path of the CA file, such as the one Supabase offers for download): `require` does not check the server. Port 6543 is refused (below) |
| `SCRIBE_MIGRATION_DATABASE_URL` | Role `scribe_owner`. Only the migrations use it |
| `SCRIBE_COMPILER_DATABASE_URL` | Role `scribe_compiler`, the same database. **Unset: no compiling, checking or editing by command (503); all else works** |
| `SCRIBE_ERASER_DATABASE_URL` | Role `scribe_eraser`, the same database. **Unset: no account can be closed (503); all else works** |
| `SCRIBE_EXAM_DATABASE_URL` | Role `scribe_exam`, the same database. **Unset: no exams (503, and `available: false`); all else works** |
| `SCRIBE_NODE` | The `node` program, when it is not on the `PATH`. Not read from the file |
| `SUPABASE_URL` | Gives the issuer (`.../auth/v1`) and the JWKS address |
| `SCRIBE_JWT_SECRET` | The HS256 secret of an older project, 32 bytes or more. Whoever has it can sign in as anyone |
| `SCRIBE_JWT_ISSUER`, `SCRIBE_JWT_AUDIENCE`, `SCRIBE_JWKS_URL` | Override the above. Audience: `authenticated` |
| `SCRIBE_ENV` | `production` (the default) or `development` |
| `SCRIBE_DEV_AUTH` | `1` turns on the development sign-in. A settings error (every call 503) in production, beside a real sign-in service, or with a database elsewhere |
| `SCRIBE_API_CORS_ORIGINS` | Comma list of whole origins, default `http://localhost:3000`. No wildcard, no cookies |
| `SCRIBE_ENV_FILE` | Another file than `backend/.env`; empty for none |
| `SCRIBE_LOCAL_PG`, `SCRIBE_LOCAL_PG_PORT` | `devtools.localpg`: 16 (default) or 18; port, default 54330 |
| `SCRIBE_TEST_PG18` | `1` runs the PostgreSQL 18 tests too (Tests, below) |
| `SCRIBE_HOSTED_CHECK`, `SCRIBE_HOSTED_TOKEN` | Turn on `devtools.hosted_check`; one access token for it to check |

### Supabase setup (for the owner of the project)

**Nothing here has been run on Supabase.** The scripts and the checks were run on a simulation: PostgreSQL 16.15 on this machine, with roles and defaults copied from
Supabase's published scripts (`tests/supabase_like.py`) and a small stand-in for the pooler (`tests/pooler.py`). Do the steps in this order.

1. **Read `supabase/setup/001_scribe_roles.sql`, then run it** in the dashboard: SQL Editor, new query, paste the whole file, Run. It makes the two roles and lets `scribe_owner` make a
   schema; it revokes nothing. The result shows two rows: `may_sign_in` true, the next six columns false. If it stops with "nothing was changed", read the message; nothing was.
   *Undo:* run `supabase/setup/001_scribe_roles_undo.sql` the same way. After step 5 that also deletes the schema `scribe` with every account in it.
2. **Make the passwords:** in `backend/`, `.venv/Scripts/python -m devtools.scram`. It writes `backend/.scribe/hosted-passwords` (git-ignored) and prints two `alter role` statements. Run those two in
   the SQL Editor. They hold SCRAM verifiers, not the passwords: the editor may keep what you run, and then keeps no usable password (the passwords are 192 random bits; do not use your own words here).
   If you type `alter role ... password 'clear text'` instead, assume that the editor's history and the database's logs keep it. *Undo:* `alter role scribe_app password null;` (and `scribe_owner`).
3. **Get the CA certificate:** Database Settings, SSL Configuration, download. Put it in a folder with a plain ASCII name outside the repository. Nothing to undo.
4. **Fill in `backend/.env`** (git-ignored; keep the `SUPABASE_URL` line): copy the two lines of `hosted-passwords`. Use the **session pooler** address of the Connect dialog: the host
   `aws-...pooler.supabase.com`, port **5432**, and your project's reference after the dot of the user name. Path of the certificate in full, with `/`; `%20` or a space for a space, `%2B` for a `+`:

       SCRIBE_DATABASE_URL=postgresql://scribe_app.PROJECT_REF:PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/certs/prod-ca.crt
       SCRIBE_MIGRATION_DATABASE_URL=postgresql://scribe_owner.PROJECT_REF:PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/certs/prod-ca.crt

   Then delete `hosted-passwords`. Leave `SCRIBE_JWT_SECRET` and `SCRIBE_DEV_AUTH` out. *Undo:* remove the lines.
5. **Run the migrations:** `.venv/Scripts/python -m app.api_v1.migrate upgrade`. It runs as `scribe_owner`. No output but Alembic's and exit code 0 is success; an error names no value.
   *Undo:* `... migrate downgrade base` (deletes every account; an empty schema with the version table stays).
6. **Check it**, before anyone uses it and with the service stopped: `$env:SCRIBE_HOSTED_CHECK="1"; .venv/Scripts/python -m devtools.hosted_check` in PowerShell. It is off without that variable. It uses the
   two roles and nothing else, refuses when any table holds a row or is not in the attack list, and makes and removes three random users (with documents) and one protected table. Over the internet it may take 15 to 60 minutes (a guess: it was never done). It prints no
   URL, password or token; read the top of the file for how it reads the truth and what cannot run. To check one real access token too, set `SCRIBE_HOSTED_TOKEN` for that run only. **Send back the
   output.** If it was killed midway: it says what it could not remove; otherwise run the undo of step 5 and step 5 again, while there are no real accounts.
7. **Start the service** and open `/api/v1/ready`: 200 with five `ok`.

**For the compiler (M14), also when steps 1 to 5 were done before.** Migration `0003` needs a third role, and stops with "run ... 002_scribe_compiler.sql" until it is there; nothing of what exists is changed by that.

- **a.** Read `supabase/setup/002_scribe_compiler.sql`, then run it in the SQL editor, like 001 (which is **not** run again). One row: `may_sign_in` true, the other six false. *Undo:* `002_scribe_compiler_undo.sql`, after
  `... migrate downgrade 0002`; before `001_scribe_roles_undo.sql` when everything is to go.
- **b.** `.venv/Scripts/python -m devtools.scram compiler`: one `alter role` statement to run there, and one line in `backend/.scribe/hosted-password-compiler` for `backend/.env` (`SCRIBE_COMPILER_DATABASE_URL`, filled in like the other two). Then delete that file.
- **c.** `.venv/Scripts/python -m app.api_v1.migrate upgrade`, as in step 5; then step 6 (only while there are no rows), which checks the third role too when its line is there.
- **d.** `GET /api/v1/compiler` with a token: `available` true.

**For closing accounts (M15A), also when all of the above was done before.** Migration `0004` needs a fourth role, and stops with "run ... 003_scribe_eraser.sql" until it is there. The same four steps: read and run `supabase/setup/003_scribe_eraser.sql` (undo: `003_scribe_eraser_undo.sql`, after
`... migrate downgrade 0003`, and before the other two); `.venv/Scripts/python -m devtools.scram eraser`, one statement to run and one line in `hosted-password-eraser` for `SCRIBE_ERASER_DATABASE_URL`; `migrate upgrade`; `hosted_check` while there are no rows.

**For exams (M15B), also when all of the above was done before.** Migration `0005` needs a fifth role, and stops with "run ... 004_scribe_exam.sql" until it is there. The same four steps with `supabase/setup/004_scribe_exam.sql` (undo: `004_scribe_exam_undo.sql`, after `... migrate downgrade 0004`, **which
deletes every exam and its record**, and before the other three), `devtools.scram exam` and `SCRIBE_EXAM_DATABASE_URL`. `hosted_check` then checks the role and reads the catalog; the attacks on exams need rows that only a superuser can make, so they are not run there. **Migrate before starting this version of the service:** every call asks the database whether its user sits an exam, so on a database at `0004` all of `/api/v1` answers 503 `not_ready`. Set `SCRIBE_SIGNING_KEY` too (Trust layer, below): the development key file is not for real exams.

**Which connection.** The session pooler (5432) or a direct connection (`db.<ref>.supabase.co:5432`, user name without a reference; IPv6 only, unless the project has the IPv4 add-on). **Port 6543 is refused**
by the settings: a transaction pooler may give every transaction another server connection, so the `DISCARD ALL` that follows a request cleans some other connection, and what the request left on its own
(a session setting, a temporary table, a held cursor) is there for another user's request. The rest would work: the user's id, the timeouts and the search path are set per transaction, nothing is prepared, and the
migrations are one transaction. A transaction pooler on another port is not noticed by the service; `hosted_check` does notice it. The service also cleans each new connection before use, because a session
pooler may hand on a used one.

**What stays open there, compared with a database made by `bootstrap`** (which must never be pointed at Supabase, and refuses to be):

| | On Supabase | Why it does not open a user's rows, or that it does |
| --- | --- | --- |
| Temporary objects | `scribe_app` may make them: PUBLIC's default on a database, which is not ours to revoke | Row security applies to what they read; functions and operators in `pg_temp` are not used by the policies; they are dropped with `DISCARD ALL`. They cost the server disk space |
| Schema `public` | `scribe_app` may use it, not create in it. It may call what PUBLIC may, such as `SECURITY DEFINER` functions you put there | `search_path` excludes `public`. Such a function does what you wrote it to do: `hosted_check` lists them |
| `auth`, `storage`, `realtime`, `extensions` | Not usable by `scribe_app` in the simulation. A grant to PUBLIC inside a schema that PUBLIC cannot use is not a gap; a table that `scribe_app` can really reach outside `scribe` is reported, and `/ready` is then 503 | |
| Default privileges | Set by Supabase for what `postgres` and `supabase_admin` make in `public`. Our tables are made by `scribe_owner` in `scribe` | The setup stops if any are set for `scribe_owner` |
| `anon`, `authenticated`, `service_role` | No right on `scribe`. Do **not** add `scribe` to "Exposed schemas" and do not run the grants that Supabase's page for custom schemas shows | `service_role` has `BYPASSRLS`: with those grants it reads everyone. `rls.gaps` (so `/ready`) reports any grant in `scribe` to anyone but the two roles |
| `postgres`, `supabase_admin`, `supabase_read_only_user`, other Supabase roles with `BYPASSRLS` | **They can read and change all rows.** So can whoever has the dashboard or the `postgres` password, and Supabase. Backups hold everything | Nothing in a database protects it from its administrators |
| Realtime, replication | Nothing of `scribe` is published | `hosted_check` fails if it is |

**Not verified on Supabase:** that `postgres` may make these roles and grant `CREATE` on the database there (it owns the database in Supabase's build scripts; the setup stops if it may not); the PostgreSQL version of your
project (17 is expected); that the editor runs the file as one script; whether the editor keeps history; that a role whose password was set by a verifier can sign in through the shared pooler (it authenticates with
SCRAM secrets read from the database, so it should); that the pooler connects as the role itself (`current_user` = `scribe_app`); whether it resets a session connection between clients (its source has
`DISCARD ALL` as the default); its certificate and CA under `verify-full` on Windows; how its connection limit for a session pool (15 by default in its source) bears on the service's 5; what `supautils`, the event triggers and other roles of
the host do to any of this. The **real tokens**, their claims and the JWKS were never met by this code either.

### Endpoints

| Method and path | Notes |
| --- | --- |
| `GET /api/v1/ready` | 200, or 503 with one word per check: database, role, migrations, row security, auth |
| `GET`, `PATCH /api/v1/me` | `{base_version, display_name}`. The email comes from the token and is not stored |
| `GET`, `PATCH /api/v1/me/preferences` | `{base_version, ...}`: the fields of the settings page, in snake case; languages are `en ta hi te ml kn` |
| `POST /api/v1/auth/dev/sign-in` | `{email}`. 404 unless it is on |

`Authorization: Bearer`, one header, nothing else; a call with an exam credential is refused (403). The user's row is made by the first call. `base_version` older or newer than the stored one: 409 `stale_base` with
`head_version`. Unknown fields, wrong types, nulls and nothing to change: 422. Other codes: 401 `unauthenticated` (`reason`: `missing`, `expired`, `invalid`), 403
`account_closed`, 503 `not_configured`, `not_ready`, `database_unavailable`, `auth_unavailable`, `busy`.

### Documents (M13)

Code: `documents.py`, `document_routes.py`, `payloads.py`, migration `0002`. All paths below start with `/api/v1/documents`; all need the token, and refuse an exam credential (403).
JSON bodies (`Content-Type: application/json`), exact fields, no unknown ones. Times are ISO 8601 in UTC. Ids are lower-case UUIDs.

**`base_version` is the `version` of the document**, never of an object, in the body (in the query for `DELETE`). Every accepted write makes it one higher and answers with the new one; a write on any other version is 409 `stale_base`
with `head_version`, and nothing is written. **`Idempotency-Key`** (a header, 1 to 128 printable ASCII characters, one per thing the user wants made, the same on a retry) is required where the table says *key*. The first
call answers 201, a repeat of the same request 200 with the thing as it is now (or 404 if it was deleted since), even though its `base_version` is old by then. A key used for another request is 409 `idempotency_key_reused`. Keys
are remembered for a day (and at most the newest 2000).

| Method and path | Request | Answer |
| --- | --- | --- |
| `GET` (no more path: the list) | query, all optional: `limit` 1-100 (20), `cursor`, `sort` `created` (default) or `updated`, `subject`, `favourite` `true`/`false`, `bin` `true`/`false` (default `false`; `true` lists only the bin), `updated_from` (inclusive), `updated_to` (exclusive): date and time with offset, `q`: part of a title, 1-100 characters | `{items: [Summary], next_cursor: string or null}` |
| `POST` (no more path) *key* | `title`, `subject`, optional `language` (`en`), `words` (1-20000 characters, kept exactly), `words_language` (the document's) | Document |
| `GET /{id}` | (also for a document in the bin) | Document |
| `PATCH /{id}` | `base_version` and one or more of `title`, `subject`, `language`, `status`, `favourite` | Summary |
| `POST /{id}/duplicate` *key* | `base_version` (of the original, which does not change), optional `title` (default: the title and ` copy`) | Document, the new one |
| `POST /{id}/bin` | `base_version` | Summary |
| `POST /{id}/restore` | `base_version` (out of the bin) | Summary |
| `DELETE /{id}?base_version=N` | no body. Only from the bin: otherwise 409 `not_in_bin`. Gone for good, with words, objects and history | `{deleted: id}` |
| `POST /{id}/words` *key* | `base_version`, `text` (1-20000), `language` | Document |
| `POST /{id}/objects` *key* | `base_version`, `kind`, `payload`, optional `title` (0-200), `description` (0-2000), `spoken_names` (up to 10 of 1-100), `after`: an object's id, `null` for the first place, not sent for the last | Document and `object_id` |
| `PATCH /{id}/objects/{object_id}` | `base_version` and one or more of `payload` (whole, of the same kind), `title`, `description`, `spoken_names` | Document |
| `DELETE /{id}/objects/{object_id}?base_version=N` | no body | Document |
| `POST /{id}/objects/order` | `base_version`, `ids`: every object of the document once, in the new order | Document |
| `POST /{id}/undo`, `POST /{id}/redo` | `base_version`. 409 `nothing_to_undo`, `nothing_to_redo` | Document |
| `GET /{id}/versions` | query: `limit` 1-100 (20), `before` (a number) | `{items: [Version], next_before: number or null}`, newest first |
| `GET /{id}/versions/{number}` | | Version and `objects` |
| `POST /{id}/versions/{number}/restore` | `base_version` | Document |

    Summary  = {id, title, subject, language, status, favourite, mode, excerpt, object_count, version, created_at, updated_at, deleted_at}
    Document = Summary + {words: [Words], objects: [Object], history: {number, can_undo, can_redo}}
    Words    = {seq, text, language, received_at}
    Object   = {id, kind, title, description, payload, spoken_names, position,
                provenance: {transform, actor, sources: [{id, span: [start, end]}]}, validation: {state, verdict, checks: [{checker, verdict, detail, ...}]}}
    Version  = {number, action, object_id, target, title, object_count, created_at}

`subject`: `mathematics physics chemistry biology computer-science engineering music humanities geography`. `language`: `en ta hi te ml kn`. `status`: `draft ready needs-review`, the student's own label: it says nothing about
whether anything was checked. `mode` is always `practice`. `excerpt`: the first 200 characters of the first words, or empty. `deleted_at`: when it was put in the bin, or null. `position` counts from 1. `action`: `created
duplicated object_added object_changed object_removed objects_reordered undone redone restored`; `object_id` and `target` (the version that was restored or gone to) may be null. `title` of a Version: the document's title then.

| `kind` | `payload` (exactly these fields, 32768 bytes of JSON at most) |
| --- | --- |
| `paragraph` | `text` (0-20000) |
| `heading` | `text` (0-300), `level` 1-3 |
| `list` | `ordered` boolean, `items` (up to 200 of 0-2000) |
| `equation` | `latex` (1-5000), optional `variables`: up to 50 of `{symbol, meaning, unit?}` (0-300 each) |
| `diagram` | `labels` (up to 100 of 0-300) |
| `graph` | `x_label`, `y_label` (0-300), `points`: up to 1000 of `{x, y}` (0, or 1e-12 to 1e12 in size) |
| `code` | `language` (0-300), `code` (0-20000) |
| `music` | `notation` (0-300), `text` (0-20000) |
| `label` | `text` (0-300) |

Titles and spoken names are trimmed and may not hold control characters. Other text is kept as it is; a null character or half of a surrogate pair cannot be stored and is refused (422), never dropped.

**Errors** besides those above: 404 `not_found`, word for word the same for an id that is another user's, unknown, misspelt or deleted; 409 `in_bin` for any write to a document in the bin but `restore` and `DELETE`; 422
`validation_error` (`errors` as elsewhere; no value is quoted); 422 `limit_reached` with `limit` and `max`. Limits: 500 documents per user, bin included (`documents`); per document 200 objects (`objects`), 100 pieces of words
and 200000 characters of them (`words`), 524288 bytes of objects (`bytes`); 1 MB per request (413).

**Pages.** The order `created` never changes, so a document that exists throughout is listed exactly once whatever is written meanwhile. With `sort=updated` a document is never listed twice, but one that is changed while the
pages are read moves to the front and can be missed; use it for "recent", first page only, or read again. Any accepted `PATCH` counts as an update, a favourite too. A cursor works only with the filters and the order it came from. The search
compares titles only (not content), ignoring case; `%`, `_` and `\` are ordinary characters.

**Words** are what the student gave, kept exactly and in order (`seq`). Nothing edits or deletes one, short of deleting the document: no endpoint, no privilege, and a trigger that refuses even a superuser who has not switched it off. `sources` of an object point into them:
`id` is `seq`, `span` counts UTF-16 code units (JavaScript's `slice`), and the database checks that it lies inside.

**Verdicts, transform classes, makers and sources belong to the server** (M14 writes them, below). A new object has `validation {state: "not-validated", verdict: "unchecked", checks: []}`, `transform` null ("not classified"), `actor` `student`, no sources. `scribe_app`, the role
all requests run as, has **no privilege to insert or update** the columns `validation_state`, `verdict`, `checks`, `transform`, `actor`, `source` and `air` (column grants of migration 0002), and a trigger puts the old values back should
one ever be granted. `scribe_compiler` writes them. Changing `payload`, `title` or `description` sets the validation back and drops a `T0` or `T1`; a `T2`, `T3` or `T4` and the maker stay, also through undo, restore and
duplicate, which bring back **no verdict** for any object of the document: they are to be checked again. `state` is one of `consistent needs-review inconsistent not-validated`, `verdict` one of `verified consistent unchecked conflict invalid`, and the database
refuses a pair that disagrees.

**History.** Every change of the objects (add, change, remove, reorder) makes one version: an immutable picture of all objects, taken by the database itself from the rows (the app supplies only the reason). Undo, redo and restore add a version
too; none is ever rewritten. Undo goes back to the state before the one shown, redo goes forward again, with the same object ids; a new edit or a restore ends the redo (what was undone stays in the history and can be
restored). **Not undone**, and not ending a redo: title, subject, language, status, favourite, the bin, words, verdicts. A restore can be undone. Kept per document: the newest 100 versions, and of those no more than 4 MB; older ones are dropped for good
by the database when a new one is made, which is the only way a version goes while its document exists. So `can_undo` can become false with older states gone.

**Ids and owners.** Every key is `(user_id, id)`, and a child refers to `(user_id, document_id)`. Foreign and unique keys are checked past row security; made this way, they compare only rows of one owner, so they tell nobody
whether an id exists, and deleting a document can only reach its owner's rows. Deleting for good needs `deleted_at` (a restrictive policy).

**Exams.** Documents are practice work: the column `mode` takes nothing but `practice` and the app cannot write it, and exam credentials are refused, so no exam answer lands here. `/api/v1` **cannot know that its user is sitting an
exam** (a `/v1` sitting has no account), so it does not stop a candidate from opening their own documents on another screen. M15 must (docs/m12-plan.md).

### Compiler (M14)

Code: `compiler/` (the worker, TypeScript), `app/api_v1/compiler.py` (runs it), `compiled.py`, `compile_routes.py`, `ai.py`, migration `0003`. **Off (503 `compiler_unavailable`, `not_configured`) without
`SCRIBE_COMPILER_DATABASE_URL`; `no_node` without Node.** Everything else of `/api/v1` then works as before, and the words are kept.

**What it is.** The engine of `web/src` (the store, the Speak-to-Edit commands, the five subject modules and their checkers), bundled **unchanged** by `node compiler/build.mjs` into `compiler.generated.mjs`. A document is its words, given
again to a new engine in practice mode, in order, each as what it was: dictation, command or answer. So the same words give the same objects, and provenance, grounding, refusals, confirmations and verdicts are the engine's own.
`compiler/{nodes,replay,objects}.ts` add only: names for nodes that stay the same between runs; one object for each top-level node; the rule that a command to one object changes that object only; and the Semantic Lock below.
`manifest.json` has the hash of the sources; a test fails when the bundle is stale, and the service refuses a bundle that is not the one of the manifest. `golden.json` is what the same engine says of every seeded demo script when driven directly, without the worker.

| Subject | Read by | Objects | Not read |
| --- | --- | --- | --- |
| `mathematics` | maths module | one `equation` per problem, step, equation; `paragraph` for unread sentences and for one with an open question | sentences that are not maths: kept word for word, `needs-review`, with the reason |
| `physics` | incline module (Tamil too) | `list` (sentences), `equation`, `diagram`, `graph`, `list` (variables and units) | a sentence without a claim stays in the list, named in the check. **It knows blocks on inclines only**: other physics gives empty projections and "no claim was found" |
| `computer-science` | code module | `list` (the steps as said), `code` (pseudocode), `code` (Python), `diagram` (flowchart) | an unread step stays a step, marked; without any algorithm one unread `paragraph` |
| `music` | music module | `music` (swaras), `music` (grid), `music` (staff) | as above. **One raga (Mayamalavagowla) and one tala (Adi) are known** |
| `humanities` | writing module | `heading`, `paragraph`, `list` | a self-correction that cannot be placed with certainty: the sentence as typed. **No fact is ever checked** |
| the other four | nobody | one `paragraph` per piece of words | all of it: "no reader for this subject yet" |

| Method and path (after `/api/v1`) | Request | Answer |
| --- | --- | --- |
| `GET /compiler` | | `{available, reason, engine, subjects, stages: [], limits, ai: {available, reason}}` |
| `POST /documents/{id}/compile` | `base_version` | Done, and `took_ms`. Synchronous: **there are no stages to show** |
| `POST /documents/{id}/validate` | `base_version` | Done. Every compiled object is checked again; nothing else changes and no version is made |
| `GET /documents/{id}/compilation` | | Compilation |
| `POST /documents/{id}/lock` | `base_version`, `on` (boolean) | Done |
| `POST /documents/{id}/objects/{oid}/edit` *key* | `base_version`, `text` (1-1000: a command, as said), optional `confirm` (boolean) | Done |
| `POST /documents/{id}/objects/{oid}/answer` *key* | `base_version` and either `reading` (1 or 2) or `text` (1-200: the answer as said) | Done |
| `GET /documents/{id}/objects/{oid}/speech?level=` | `brief` (default), `detailed`, `structural` | `{object_id, level, text, from: "compiler" or "payload", validation: {state, verdict}}` |
| `GET /documents/{id}/objects/{oid}/provenance` | | `{object_id, transform, actor, made_by_hand, sources: [{seq, span, text, kind, given, language}], derived_from: [{object_id}]}` |
| `GET /documents/{id}/transformations` | | `{items: [Transformation]}` |
| `POST /documents/{id}/polish` *key* | `base_version`; `humanities` only | Done |
| `POST /documents/{id}/transformations/{tid}/decision` *key* | `base_version`, `decision`: `accept reject restore`; `reading` (1-3) to accept an AI's | Done |
| `POST /documents/{id}/objects/{oid}/ai` *key* | `base_version`, `send_to_ai: true` (the student's yes, this time) | Done |
| `POST /documents/{id}/words` | (M13) also takes `kind`: `dictation` (default) or `command` | Document |

    Done           = {document: Document, compilation: Compilation, changed: [object id], rechecked: [object id]}
    Compilation    = {compiled, current, same_engine, reader, semantic_lock, words: [Word], questions: [Question], stale: [{object_id, why}], kept_as_edited: [object id]}
    Word           = {seq, kind, given: "words" or "button", read_as, state: "read" "unread" "refused" "set-aside" "not-compiled", reason, say}
    Question       = {object_id, kind: "reading" or "conflict", text, why, readings: [{number, label, latex, speech}], where?: [{object_id, part?} or {text}]}
    Transformation = {id, object_id, what: "object" "wording" "cut" "reading", class: T0-T4 or null, status: "applied" "held" "accepted" "rejected" "stale", actor, before, after,
                      reasons, decisions: what may be decided now, by, name?, readings?, picked?}

`current`: the answer belongs to the state shown and to all words; when false, `questions`, `stale` and `kept_as_edited` are empty: compile (new words) or validate (after undo, redo, restore, duplicate). `same_engine`: false after an update of
the engine. `say` is what the engine said (read it aloud); `reason` is why words were not read or not carried out. A check of an object may have `where: [{object_id, part?} or {text}]` and `question`.

**Errors** besides those of M13 (409 `stale_base` and `in_bin`, the same 404 for everything that is not mine): 422 `command_refused` with `detail` in words to read aloud and `reason` (`unparseable ambiguous_reference more_than_one no_change by_hand
compile_first no_reader not_open not_unread already_held too_long stale_base failed` and the engine's own); 409 `confirmation_needed` with `say`: ask, and repeat the call **with a new key** and `confirm: true`; 503 `compiler_unavailable` with
`reason` (`not_configured no_node bundle timeout crashed bad_output too_much_output limits stopped`); 503 `busy`; 503 `ai_unavailable`; 422 `limit_reached` (`objects words bytes object_bytes object_text result_bytes compiler_input`). **After any of them
nothing was stored or changed**, the text of a refused command or answer included: keep it in the box.

- **States.** `verified` and `consistent` are `consistent`; `conflict` and `invalid` `inconsistent`; `unchecked` `not-validated`; `needs-review`: an open question, unread words, a stale upstream object, or a warning. Show the verdict's word beside
  it. A checker that runs out of its 2 s is `unchecked`. Nothing an AI wrote (T4, or maker `ai_proposal` for Verified) can be verified: a `CHECK` in the database.
- **Compile** makes what all the words say now. An object changed by hand is the student's: kept, not overwritten, listed in `kept_as_edited`, unchecked. One **removed by hand comes back**, because the words still say it: to remove it for good, say so
  (`edit`, "delete it"). The student's order, and their spoken names, stay. An undone command or answer is not carried out again (`set-aside`) until redo; dictation always counts.
- **An open question** shows the student's words, not one of the readings. `why` is where the readings give different numbers. The answer is recorded as words (`answer`), and the object cites it.
- **One object.** A command may change its object and what is derived from it. In physics, music and code the objects are views of one thing, so all of them follow. Anything else: `more_than_one`. "It" means the object. A command that takes effect is recorded as words
  and cited. There must be no uncompiled words.
- **Cascade.** When an object is changed or removed by hand, the verdicts of what was derived from it are dropped at once, by the database. `stale` says what and why, also for the engine's own ("doesn't include the new force F").
- **Semantic Lock** (per document, the preference's value at first, copied by duplicate). Off: `polish` applies T2 (edits from a closed list that keep the meaning), holds T3. On: T2 is held too, and nothing is changed before it is accepted. The lock of the moment the
  words were given counts. Cuts are T3 proposals, one decision each. `restore` goes back to the student's words. **The polish is simulated** (fixed rules, no AI, one unsafe rule on purpose): show `by`.
- **Buttons.** Where a button stands for words (`answer` with `reading`, `confirm`, `polish`, decisions) SCRIBE writes a short command or answer as words, marked `given: "button"`. They count towards the 100 pieces of words of a document.
- **AI** (`ai.py`). One interface, `Provider.read`. Without `ANTHROPIC_API_KEY` there is none. Only unread words of mathematics, only when the student asks for that object with `send_to_ai: true`, never while a sitting is live or paused on this service or with an
  exam credential. What comes back is checked by the worker, stored as **held**, and is part of the document only when picked: T4, `ai_proposal`, never checked. Everything was tested with a stand-in that sends nothing; **never run against the real API.**
- **Typing an AI's words in by hand** makes the object the AI's (T4, `needs-review`), by a trigger, in any document of that student, also when they are dictated and compiled: the same text (LaTeX, plain, or as spoken) but for spaces and capitals, or 8 characters or more of it inside a
  longer text. **Not seen:** the same thing in other words or notation, shorter texts, text of an AI outside SCRIBE, and what the student's own words already said. Writing the same formula independently is marked too. The simulated polish's words are not watched for.

**Limits.** 10 s for a run (an `edit` does the work twice, with a confirmation four times), 2 at once, 5 s of waiting; 2 MB in, 6 MB out; 192 MB of heap; one object at most 20000 characters; the whole result 1 MB. The words of a document can be too much for one run: 503 `timeout`, and they stay.

**What holds the worker.** A new `node` process for each request, so nothing is left for the next; words only on standard input, nothing in arguments, environment, files or logs; standard error is thrown away. Node 24's `--permission` was tried here: no file but the
bundle can be read, none written, no child process, worker thread, addon, WASI or inspector. **It does not close the network** (there is no `--allow-net` in Node 24.15): the bundle has no import and no network call (a test looks), `fetch`, `WebSocket`,
`process.getBuiltinModule` and the like are removed before a word is read, and no code can be made from a string. That holds as long as the engine has no bug that runs an attacker's code; nothing outside the process holds it. On Windows a job object
limits the process to 768 MB, forbids a second process, and kills it with the service. On Linux and macOS its writable memory (heap or not) is capped at 768 MB with `RLIMIT_DATA`; a second process is not forbidden there (the `--permission` flag already closes child processes). Run on Linux in Docker on 2026-12-03. A run may take `SCRIBE_COMPILER_SECONDS` (default 10, 1-25), `SCRIBE_COMPILER_WORKERS` run at once (default 2, 1-2) and a call waits `SCRIBE_COMPILER_WAIT` for one (default 5, 0.5-20): for a small machine see `render.yaml`.

**The third role.** `scribe_compiler` signs in by itself, with its own password and pool. Not `NOLOGIN` with `SET ROLE`: then `scribe_app` would have to be its member, and an SQL injection there could take it up; a login role needs no membership, which is also what Supabase allows. Only it
can write `validation_state verdict checks transform actor source air`, `versions.words_used`, `compilations` and `readings`. It is under the same forced row security, with policies and column grants of its own, and **cannot** change or delete words, add dictation, change a
payload, title, document, account or history, or remove an object made by hand. `rls.gaps` reports a grant of its columns to `scribe_app`, any membership, and any missing policy.

**What proves that a result came from the worker?** Nothing but this process. The service starts the worker, checks the shape of the answer and writes it as `scribe_compiler`. **Whoever takes over the API process has both passwords, and can write any verdict for any user.** The role keeps that from SQL
injection in the app's queries and from mistakes in them; it does not keep it from the process. What helps afterwards: a result can be worked out again (`validate` replays the words and puts a made-up verdict right), and `compilations.engine` says which engine it was. A separate
compiler service that alone has the password would be stronger: the owner's decision.

### Exports, oral defence, knowledge graph, leaving (M15A)

Code: `export_routes.py`, `practice.py`, `practice_routes.py`, `account_routes.py`, `limits.py`, `compiler/{defence,render,doors}.ts`, migration `0004`. Paths after `/api/v1`. Tokens, exam credentials (403), the same 404, strict bodies and *key*
as in M13. **Exams are M15B and are not in this.**

| Method and path | Request | Answer |
| --- | --- | --- |
| `POST /documents/{id}/export` | `base_version`, `format` `docx pdf latex html markdown`, optional `appendix` (false) | the file (below) |
| `GET /defence` | | `{available, reason, experimental: true, label, subjects, languages: ["en"], limits: {answer_characters}}` |
| `POST /documents/{id}/defence` *key* | `base_version` | Session |
| `GET /documents/{id}/defence` | | `{items: [Head and {question_count, answered_count}]}`, newest first |
| `GET /defence/{sid}` | | Session |
| `POST /defence/{sid}/answers` *key* | `question` (a `key`), `text` (1-5000, kept exactly), `language` | Session |
| `DELETE /defence/{sid}` | | `{deleted}`: with its answers and what was kept from them |
| `GET /me/knowledge/consent` | | Consent |
| `POST /me/knowledge/consent` | yes: `granted: true`, `notice_version` (of the notice that was shown). No: `granted: false`, `delete` (true or false: ask) | Consent and `deleted` (`{nodes, edges, evidence}` or null) |
| `GET /me/knowledge` | | Graph |
| `POST /me/knowledge/nodes` *key* | `label` (1-120), optional `subject`, `note` (0-2000) | Graph and `id` |
| `PATCH /me/knowledge/nodes/{nid}` | `base_version` (the node's) and one or more of `label note subject` | Graph |
| `DELETE /me/knowledge/nodes/{nid}?base_version=N` | | `{deleted}`: with its edges and evidence |
| `POST /me/knowledge/nodes/{nid}/merge` | `base_version`, `other` (a node's id), `other_version` | Graph: `other` is gone, its edges and evidence are the first one's; its label and note are not kept |
| `POST /me/knowledge/edges` *key* | `from_node`, `to_node`, `kind` `related prerequisite same_as`, optional `note` (0-300), `document_id`, `object_id` | Graph and `id`. Of a `prerequisite`, **`from_node` comes first**: `from_node` is the prerequisite of `to_node` ("from comes before to"). `related` and `same_as` have no direction that means anything |
| `DELETE /me/knowledge/edges/{id}`, `DELETE /me/knowledge/evidence/{id}` | | `{deleted}` |
| `POST /me/knowledge/evidence` *key* | `document_id`; `node_id` or `label` (and `subject`); and `object_id`, or `session_id` and `answer_id`, or neither | Graph and `id` |
| `GET /me/knowledge/export` | | the Graph with whole `words`, as a JSON file |
| `DELETE /me/knowledge` | | `{deleted: {nodes, edges, evidence}}` |
| `GET /me/data?after=` | `after`: `next` of the part before | ZIP: `account.json`, `documents/{id}.json`, `about.json {made_at, complete, next, what}` |
| `POST /me/close` | `base_version` (of `GET /me`), `confirm: "erase my account"`, `data_exported: true` | `{closed, kept: [text], sign_in: text}` |

    Head     = {id, document_id, document_version, document_title, subject, experimental: true, created_at}
    Session  = Head + {label, left_out: [{question, why}], questions: [{number, key, concept, level: "recall" or "explain", text, why, object_id}],
                answers: [{id, question, text, language, created_at, feedback: {read, points: [{id, name, present: true, false or null, quotes: [text], hint: text or null}]}}]}
    Consent  = {granted, notice_version, at, notice: {version, text}}
    Graph    = {consent, meaning: {state: text}, nodes: [Node], edges: [{id, from, to, kind, note, document_id, object_id, added_at}]}
    Node     = {id, label, subject, note, version, added_at, updated_at, state, counts: {encountered, explained, demonstrated}, evidence: [Evidence]}
    Evidence = {id, node_id, kind, title, words, words_cut, verdict, document_id, document_title, object_id, session_id, answer_id, kept_at}

**Errors** new here: 409 `consent_needed` (`notice_version`), 409 `stale_notice` (`notice`), 422 `defence_refused` with `reason` `no_rules no_questions compile_first` (`detail` to show, `left_out`), 422 `unparseable` (`object_ids`), `unsupported_glyphs`
(`characters`), `unsafe_content`, 503 `export_unavailable` (`reason` `no_pandoc no_typst tool renderer_...`), 504 `export_timeout`, 500 `export_failed`, 503 `erasing_unavailable`, 429 `rate_limited` (`kind`, `retry_after`, header `Retry-After`), 422 `limit_reached`
(`export_blocks export_bytes export_size compiler_input consents defence_sessions defence_answers graph_nodes graph_edges graph_evidence graph_labels graph_same_edge`). A browser can read `Content-Disposition`, `Retry-After` and `X-Content-SHA256`.

**Exports.** Made while the request waits (50 s at worst: Pandoc 20, Typst 30; the text formats 10), four at once with `/v1/exports`, and **stored nowhere**: the tools' temporary directory is deleted before the answer is sent, so there is no link, no status, nothing to expire. A
job would need the words in a table or on a disk, a second place to protect and to forget; it would be right if exports took minutes. A tool that is too slow is killed; a browser that goes away does not stop it.
DOCX (Word equations) and PDF are the service of `/v1/exports`; LaTeX, HTML and Markdown are the renderers of `web/src/core/doc`, unchanged, in a Node process like the compiler's (`render.generated.mjs`). Objects in order, each followed by the
word of its verdict and who said it; diagrams and graphs as text and tables (**no drawing is in the file**); then what was and was not checked; `appendix` adds the words exactly and the transformations. What is held, rejected or overtaken is counted
and never shown. Wording that rules or an AI changed is marked where it is, with the student's own. An equation that cannot become a real one: DOCX and PDF refuse and name the object, the others show it as typed (`X-Scribe-Typed-Equations`). Characters
that a file cannot hold become U+FFFD, and the file says how many. PDF limits as under "Exports" below. 1900 blocks, 20 MB.

**Oral defence** (Experimental, practice only): **no score, no pass or fail, no verdict**, and no such field. Ten fixed questions in four subjects (`defence.ts`; the one of `oral.ts` is used as it is), each asked only when the engine's own nodes of *this* document raise it, and left out when what it is
about is in conflict, open, unread, changed by hand or an AI's. Subjects without rules are refused, and so is a document that raises none. Feedback says which points of the rule were found, each with a quotation that the service checks to be in the answer, and which were not. It is patterns of English words: it misses right answers in other
words and can be pleased by wrong ones; an answer in another language is `read: false`, with `present: null`. Not built: levels to choose, transfer questions, contradictions with earlier answers, misconceptions (blueprint 4.6).
Points are not shown before there is an answer. Answers are stored as `scribe_compiler` with their feedback in one step; when the worker fails nothing is stored. An answer changes nothing in the document.

**Knowledge graph.** Off until a yes to the notice, which is stored with its version and time; a no takes effect at once, in the database (a restrictive policy and a lock; what is there can still be seen, exported and deleted). `knowledge_graph_visible` of the preferences is a way of showing things, **not consent**. Nothing is collected: a node, an
edge or a piece of evidence is there only because the student sent that one request. The kind of evidence, its words and verdict are set by the database from the source: `demonstrated` is an object that is **Verified** at that moment (nothing by an AI, no T3 or T4), `explained` an answer in which a point was found, `encountered` anything else. The state of a
node: `null` without evidence; `demonstrated` needs such an object *and* evidence from another document or session; else `explained`, else `encountered`. **Never mastery**; `meaning` has the words to show. Different from blueprint 4.8: no "passed" question exists, so none counts; no decay, no ontology, no "uncertain" or "needs practice". Deleting a document or a session deletes
what was kept from it. **Minors:** SCRIBE does not know anyone's age. See `docs/m12-plan.md` for what must be decided first.

**While a sitting is open on this service** (as for the AI) sessions are not started, answered or shown, and the graph is not shown or changed: 403 `policy_forbidden`, for everyone, because a sitting **of `/v1`** has no account to narrow it to. Deleting, a no, and exporting one's graph or data work then. A sitting of `/api/v1/exams` closes nothing for others, and everything here for its own account (403 `exam_in_progress`, deleting and exporting included; below).

**Rate limits** (`limits.py`), a bucket per kind that fills evenly, per user and per address:

| Kind | Per user | Per address | What |
| --- | --- | --- | --- |
| `sign_in` | | 20 a minute | development sign-in |
| `edit`, `words` | 240, 60 a minute | 960, 240 | other writes; words |
| `compile` | 40 a minute | 160 | compile, validate, edit by command, answer, polish, decide, start and answer a defence |
| `export`, `ai` | 10, 5 a minute | 40, 20 | |
| `practice` | 60 a minute | 240 | graph, deleting a session |
| `data`, `close` | 6, 5 in ten minutes | 24, 20 | own data and graph export; closing |
| `join` | 10 in ten minutes | 40 | giving an exam's code |
| `exam`, `exam_words` | 240, 60 a minute | 960, 600 | other writes of exams; words of an answer (a class may share an address) |

Reading, and saying no to the graph, are not limited. **In the memory of one process**, which is what this service is: a restart forgets, and a second process would allow everything once more (PostgreSQL would then have to hold them, under a role of its own, because a count per address belongs to no user). The address is the connection's; no
header is believed, so behind a proxy all users share the limits per address. Failed tokens are not counted.

**All of one's data.** Every table (a test compares with the schema), in parts of about 64 MB; documents that change meanwhile are each consistent, the whole is not one moment. Not in it: the sign-in service's record, backups.

**Closing an account** is immediate and final: no waiting period. `scribe_eraser`, a fourth login role (off without `SCRIBE_ERASER_DATABASE_URL`), may set `deleted_at` on its transaction's user, and may delete rows only of an account that is closed: its restrictive policy says so, so a mistake in a query cannot erase an open one, and `scribe_app` can do neither.
It deletes documents, graph, consents, keys and preferences; the rest goes by foreign keys. What another call was writing at that moment is either seen and deleted, or refused (`still_open`, a trigger that runs after the foreign key to the user has its lock). No `SECURITY DEFINER`. **Kept:** the id and the times of the account (the display name is removed), because without that row a token that is still valid would open a new account; a closed
one answers 403. **Not done by it:** the sign-in service's own user, with the email. On Supabase that is `auth.users`, deleted in the dashboard or by its admin API with the service key, which this backend never has: whoever runs it must do that (and may then delete the kept row as the database's administrator). Backups and the database's logs keep what they hold until they expire. Nothing asks for
the password again: whoever has the token can close the account. **Exams:** refused (403 `exam_in_progress`) during one's own sitting and while a sitting one runs is open, in the database too; exam rows are never erased (next section).

### Exams (M15B)

The engine is the trust layer's below (states, clock, policy, chains, gate, tokens, signed record), unchanged, with a PostgreSQL store (`exams.py`) and the compiler in exam mode (`compiler/exam.ts`, a bundle of its own). Design and reasons: `docs/m12-plan.md`, M15B. `/v1` is as it was.

**Examiner:** an account that an administrator of the server made one, by its `GET /me` id: `python -m app.api_v1.examiners grant|revoke|show ACCOUNT_ID` (as `scribe_owner`; no request, role or field can do it). Revoked: makes, changes, invites for and starts nothing; can still pause, resume, extend, close, sign off and read what was started.
**Candidate:** an account that gave the one-time code of one exam. One exam has one candidate; for a class, make one exam each. All bodies are strict (unknown fields 422); `by` (1-200) is the name the examiner wants in the record. *key*: needs `Idempotency-Key`. *token*: needs `X-Scribe-Policy` from `connect`.

| Under `/api/v1/exams` | Body | Answer |
| --- | --- | --- |
| `GET ` | | `{available, reason, compiler, examiner (bool), sitting (id or null), exams: [{id, role, title, mode, state, candidate, joined, created_at, started_at}], notice, modules, modes, limits}`. Works in a sitting (then only that exam is listed): **ask it first, on every load** |
| `GET /key` | | `{kid, alg, public_key}` |
| `GET /{id}` | | The exam (below). Both roles |
| `POST ` *key* | `title, mode (scribe assessment), base_minutes (≤ 600)`, optional `examining_body, compensatory_minutes (≤ 600; default 20 an hour), candidate (the name or roll number on the paper), questions: [{text, module (maths physics music code writing), number?, marks?}] (≤ 50)` | 201 the exam; 200 the same key again. 403 `not_examiner` |
| `PATCH /{id}/paper` | `by` and any of `title, examining_body, base_minutes, compensatory_minutes` (null: by the rule). The mode never changes | The exam |
| `POST /{id}/questions` *key*, `PATCH /{id}/questions/{q}`, `POST .../remove`, `POST .../approve` | `by`, and the question's fields. Editing revokes its approval; all approved: `questions_approved` | The exam (and `question_id`) |
| `POST /{id}/invite` | `hours` (1-336, default 72) | 201 `{code, expires_at}`: shown **once**; a new one ends the old one. 409 `exam_refused` `joined` |
| `POST /{id}/start` | `by` | The exam, `live`. 409 `exam_refused`: `candidate_not_ready` (not joined, or `ready` is over an hour old), `candidate_busy` (sits another) |
| `POST /{id}/pause`, `/resume`, `/extend` *key*, `/close`, `/sign-off` | `by`; pause and close also `reason`; extend `reason, minutes` (1200 in all) | The exam. Close ends it without a submission, for good. Sign-off: `{ok, problems, receipt}`; it refuses when a chain does not verify |
| `GET /{id}/log` | | Examiner: `{state, session: [...], heads, problems}`. `heads` null until handed in |
| `GET /{id}/record`, `/script` | | Examiner, after submission (record: also after closing). The signed `scribe-server-record@1`; `{digest, problems, bundle}` with the `scribe-answer-bundle@1` (answer, transcript, transformation report), made and verified by `web/src/core/exam/bundle.ts`, and its signature by `exam/signed/server.ts` |
| `POST /join` | `code` (case, spaces and dashes do not matter) | The exam. 404 for unknown, used and expired codes alike; again by the same account: 200. 403 `own_exam` |
| `POST /{id}/ready` | `{notice_version, understood: true}` | The exam. 409 `stale_notice` with the notice |
| `POST /{id}/connect` | `{take_over?}` | The exam with `token`, `expires` (12 h): keep it in memory only. 409 `connected_elsewhere`: another device, or a page that was closed; ask the person, then `take_over: true`, which ends the other (its calls: 403 `token_revoked`) |
| `GET /{id}/questions/{q}` *token* (none after the end) | | `{question_id, state, words: [{seq, ts, kind, text, worked, layer, source, hash}], head_seq, withheld, answer}`. Candidate only |
| `POST /{id}/questions/{q}/words` *token* | `{text (1-20000, kept exactly), client_seq (1, 2, 3... per question; the same again is the same words), as_command?, input_layer? (L1-L4), input_source?}` | The above with `seq, kind (dictation command answer), worked, changed, ok, say, result, code?, hash, prevHash, ts` and, on a repeat, `replayed` |
| `POST /{id}/submit` *token* | `{step: request, confirm, cancel}` | `request`: `{awaitingSubmitConfirm, unanswered}`. `confirm`: `{state: submitted, heads}`. Any other input in between cancels it |
| `POST /{id}/integrity` *token* | `{kind: focus_lost focus_regained offline online input_source_changed, detail?}` | `{recorded}` |

**The exam:** `{id, role, mode, state, paper: {title, examiningBody, mode, baseMinutes, compensatoryMinutes, compensatoryRule}, questions (the candidate: only once it was started, so not of an exam that was closed before) [{id, number, text, marks?, module, document_id, approved (examiner)}], timing: {totalMs, usedMs, remainingMs, running, extra, rule, ...}, awaitingSubmitConfirm, candidate, joined, ready_at,
started_at, closes_at, check_mark}`; the examiner also `log`, the candidate also `notice` and `connected`. `check_mark` is eight signs that both see: the invigilator compares them, to know that the right account joined. Show the server's `timing` and read it again; count down between reads only for display.

**`answer`:** `{objects: [{key, kind, title, description, payload, spoken_names, source, transform (T0 T1), actor, unread, question, speech: {brief, detailed, structural}}], withheld, expects (null, or {kind: confirm question, say}), can_undo, can_redo}`. Kinds and payloads as in Documents. **There is no verdict and no check in it, and the database refuses one.**
`expects`: say or send the answer ("yes", "no", "first") as ordinary words; the engine knows it as one. Edits, undo and redo are words with `as_command` (or "Scribe, ..."). `worked: false` (`code` `not_worked_on`): the compiler failed; the words are in the record, marked, and the answer did not change; say them again. Navigation, "submit" and "time" are the page's: they are not words.

**States:** `draft questions_approved live paused time_up submitted signed_off closed`. Refusals: 423 `session_closed` with `state` and `words_kept` (kept in the log, outside the answer; false only after signing off or closing: keep them on the page and say so); 403 `policy_forbidden` with `reason` (`wrong_role`, `token_missing`, `token_invalid`, `token_expired`, `token_revoked`,
`token_wrong_session`, `token_stale_policy` (connect again), `no_signing_key`, `not_examiner`, `own_exam`); 413 `payload_too_large` (an answer holds 1000 entries, 200,000 characters); 404 for every exam one has no part in; 503 `busy` (send the same `client_seq` again), `exams_unavailable`.

**What a client must never decide:** who is an examiner; the mode; whether an exam is open, how much time is left, or that it is over (read `state` and `timing`); whether words were kept (`words_kept`, or a 2xx; until then keep them and send the same `client_seq` again); that something was submitted (only `state: submitted`), or submit by itself, at a timer, on leaving the page or on reconnecting; to take over a connection without asking;
the kind or class of words or changes; what a check would say; whether practice is closed (`exam_in_progress` is the server's answer; `GET /exams` `sitting` says where to go). Never store the token, the words or the code in browser storage of a shared device, and never show an answer to the examiner's account. This contract is built and tested as written; nothing in it is expected to change.

**While an account sits** (from the start until submitted or closed, through pauses and `time_up`, and 24 hours at most): every other endpoint of `/api/v1` answers **403 `exam_in_progress`**, on every device and with every token, but `GET`/`PATCH /me` and `/me/preferences`; a person's *other* exams are 404 (an examiner who sits cannot look into their own). In the database: a restrictive policy on every practice
table for `scribe_app`, `scribe_compiler` and `scribe_eraser`, and a trigger with an advisory lock for a write that began before. It ends with the exam's state and by nothing else. The start waits for transactions that are under way. A compile, an AI call or an export that had read its document before the start goes on: what it wants to write then is refused, and a file it was making may still arrive. A call with an invalid body may say 422 first.

**What the database holds by itself** (migration `0005`): the steps of a sitting and whose they are; only the candidate submits; the mode, and the paper once started; a start only with a joined, ready candidate and by an examiner; one sitting per account; next row only, previous hash, append-only, for words, changes, log, tokens and idempotency; the hash of every word entry, computed again;
T0 and T1 by `student` or `system` only, at every depth of a change, and no verdict; answers are the candidate's until handed in; a code's row is visible only to who holds the code (80 random bits, SHA-256 at rest). `scribe_exam` sees no practice table and no name. **What it cannot hold:** that a change is what the words compile to, or that the log tells what happened. That is the process: whoever controls it
during a sitting can record what it likes as `scribe_exam`, for the users it names. What was already recorded it cannot change, and the signed heads show a superuser who does.

**Recorded, and not:** `notice`, in words for the candidate, who must accept it. Five integrity events sent by the page (it can be made not to send them), connections, clock drift, refused attempts, late words. No camera, sound, keystrokes, timing of typing, screen, address or device.

**Kept.** Exam rows name two accounts by id and hold the candidate's words; they outlive both accounts, because the record is the examining body's and a chain with a hole proves nothing. The record itself names no account (`candidateAccount` is a hash of exam and account). `GET /me/data` gives a candidate their own sittings (words, changes, log, the paper once started) and an examiner their papers, invitations and logs, in
`exams/`; ids of the other side and code hashes are left out. Nobody can open a closed examiner's exams through the API.

**Limits.** One process: the clock is its own (a restart costs the candidate no time and is recorded as `clock_drift`; two processes would disagree). The paper is hidden before the start by the service, not by the database or encryption. Words are worked on by a Node process per call (about half a second); if the sitting is paused meanwhile they go to the late record. Every call replays the question's words: a very long answer
ends in `worked: false`. An update of the server's engine during a sitting may do the same. No drawn (DOCX, PDF) script from here yet: the bundle is what `web/` draws from. Anonymous `/v1` (`/v1/parse`, `/v1/exports`, practice documents) knows no account, so it is not closed to one: do not serve it beside real exams. No scheduled start, no uploading of papers. A second browser profile or person is the invigilator's to see.

### What holds one user's rows away from another

1. **Tokens** (`tokens.py`, `jwks.py`): HS256 only with the secret, ES256 and RS256 (2048 bits or more) only with a key of the JWKS, chosen by key id and checked for type,
   curve and use. Then exact issuer, audience, `role` = `authenticated`, `exp`, `iat`, `nbf`, and a lower-case UUID `sub`; anonymous sign-ins are refused. The JWKS is
   cached 10 minutes, asked for at most every 30 s, and believed for an hour at most when its server is down.
2. **Transaction** (`db.py`): the service logs in as `scribe_app`, which owns nothing and belongs to no role, so there is nothing to `SET ROLE` to. It refuses (503) to run as
   a superuser, owner, `BYPASSRLS` role or member of any role. Each request is one transaction with `scribe.user_id` set for that transaction only, a fixed `search_path` and timeouts;
   a connection is rolled back and `DISCARD ALL`ed before its first use and whenever it goes back to the pool.
3. **Row level security**, enabled and forced, `USING` and `WITH CHECK`, on every table of the schema `scribe`; column grants (the app cannot change ids, owners, versions or times,
   or close an account; it may delete documents in the bin, objects, idempotency keys and versions out of the window; what the compiler writes it cannot write at all); a trigger that keeps ids fixed and counts versions. No `SECURITY DEFINER` function.
4. **A catalog check** (`rls.gaps`), in the tests and in `/ready`, that reports a table without this, anything in the schema granted to anyone but the two roles, and any table outside it
   that the app can reach. The same for `scribe_compiler`, `scribe_eraser` and `scribe_exam`. New tables use `rls.owned_table` and, where the compiler needs them, `rls.compiler_table`.

Schema: `users` (id = the token's `sub`, display name, times, version, `deleted_at`), `user_preferences` (one row per user), and from M13 `documents`, `document_words`, `objects`, `versions`, `idempotency_keys`, from M14 `compilations`, `readings`, and from M15A `defence_sessions`, `defence_answers`, `consents`, `graph_nodes`, `graph_edges`, `graph_evidence`, and from M15B `examiners`, `exams`, `exam_*` (keys start with the examiner). It is not in `public`, which Supabase's own API exposes.

### Limits

- **Never run on Supabase.** PostgreSQL 16 is tested on this machine, not 17 (which Supabase is expected to run), 18 only when asked for (and not since Windows blocked it), and only on Windows. Real Supabase tokens,
  its pooler and its roles were never met: the roles and the pooler of the tests are a simulation, and the tokens are made by hand from the documented shape. (The project's public JWKS was looked at once, by hand: one ES256
  key; a test uses a made-up key of that shape.) `bootstrap` refuses to touch another machine; the roles there are made by `supabase/setup`.
- Whoever can run arbitrary SQL as `scribe_app` can set `scribe.user_id` to anyone. RLS protects against a wrong or missing `WHERE`, not against SQL injection or a stolen password.
- A token is good until it expires: sign-out and bans at the sign-in service are not seen before that.
- `FORCE` holds `scribe_owner` too, so a data migration run by it changes **no rows, without an error**; it must lift and restore `FORCE` in its own transaction. Only
  `scribe_eraser` (and a superuser, or a role with `BYPASSRLS`) can close an account, and nobody can open one again.
- Development sign-in: anyone who can reach the service is anyone they like, and tokens die with the process. Do not put it behind a proxy.
- `rls.gaps` sees that a policy names the user, not that its condition is right.
- The preferences hold what the settings page has. There is no analytics and no field for a consent to it.

### Tests

`tests/test_api_v1_*.py` start throwaway PostgreSQL 16 servers in the temporary directory, and stop and delete them. Where the engine is not installed they are skipped, with the reason (`pytest -rs`).
**PostgreSQL 18 only runs with `SCRIBE_TEST_PG18=1`;** every run without it ends by saying that 18 was not tested. Windows Smart App Control blocks the unsigned executables of 18.6 in the wheel (`WinError 4551`): asked for and blocked,
those tests end in errors, not skips. A computer that sleeps during the run can make tests fail. `test_api_v1_supabase.py` runs the setup script, the migrations, `rls.gaps`, the attack list and `hosted_check` on the simulation of Supabase's roles, with attempts by `anon`,
`authenticated` and `service_role`. `SCRIBE_TEST_PG16_BIN` and `SCRIBE_TEST_PG18_BIN` point them at other binaries. The attack list is `tests/rls_attacks.py`: it runs directly and through HTTP with a token,
on the privileges as migrated and with every privilege opened so that only the policies stand, and once more on databases broken on purpose, where it must fail; its part for `scribe_compiler` runs as that role, on the simulation and through the pooler too. `test_api_v1_documents.py` is the document API on one shared
database, a new user per test. `test_api_v1_compiler.py` is the worker (parity with `golden.json`, kills, hostile words, made-up answers) and its API; without Node it is skipped, with the reason. `test_api_v1_practice.py` is M15A: real DOCX, PDF and text files, hostile text, sessions, the graph, limits with a clock of their own, data and closing. `test_api_v1_exams.py` is M15B over HTTP with a fake clock, the 12 exam steps of the demos (`exam-golden.json`) and records verified by the TypeScript; `test_api_v1_exams_rls.py` with `exam_attacks.py` is what the database holds, broken on purpose, and races on connections of their own. The whole suite took 16 minutes here alone, 24 with other work on the machine.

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
