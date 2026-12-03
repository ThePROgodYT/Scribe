# Putting SCRIBE on the internet: a guide for the owner

Written 2026-12-01 from what the repository says. **Nothing in this guide has been done.** SCRIBE has never run on Supabase, on Linux, in a container
or on Vercel. Every step below is therefore a plan, not a record. Where this guide says "not verified", nobody has checked it. Where it says
"check the host's page", the thing changes (prices, limits, menu names) and anything written here would soon be wrong.

How to read it: each step says what to do, what it does, how to check it, and how to undo it. Do the steps in order. If a check fails, stop and
do not go on; the step after it assumes the one before worked.

Related files: `backend/README.md` (the exact contract and the limits of every part), `docs/status.md` (what works and what was never run),
`backend/Dockerfile` and `render.yaml` (the container and its Render service), `docs/accessibility-audit-plan.md`.

---

## 1. What runs where

| Part | What it is | Where it runs | Knows about |
| --- | --- | --- | --- |
| The site | The pages people see (`frontend/`, Next.js) | Vercel | Nothing secret. Every value it has is public. It talks to the API and to Supabase's sign-in from the visitor's own browser |
| The API | One Python program (FastAPI, `backend/`) | **One container, one copy**, on a container host | The database passwords, the signing key, the optional Claude key |
| The worker | Node program that reads the student's words (`backend/compiler/`), started by the API for each request and then stopped | Inside the same container | Only the words it is given. Nothing is kept |
| Document tools | Pandoc and Typst, which make Word and PDF files | Inside the same container (they come with the Python packages) | Only the document being exported; files are not kept |
| Database | PostgreSQL | Supabase | All accounts, documents, exams and answers |
| Sign-in | Email and password accounts | Supabase Auth (the same Supabase project) | Emails and password checks. SCRIBE's API never sees a password and stores no email |

How a visit goes: the browser loads the site from Vercel. The person signs in at Supabase from the browser and gets a token. The browser then calls the
API with that token. The API checks the token, talks to the database as a limited role, and answers. The Vercel site never talks to the database.

Not covered here: `web/` (the older Vite app that holds the offline exam demo). It is a separate static site. How to host it was not looked at, and
it needs the `/v1` part of the API, which this guide recommends keeping closed (section 11, "What to close").

The API also holds an older part, `/v1`, with its own small SQLite file (exports, the Claude reading, the older signed sittings). The new Vercel
site does not call it (searched `frontend/lib`, `frontend/components`, `frontend/app`: no `/v1` address).

---

## 2. Before you start: what you need

1. A Supabase project (you made an empty one on 2026-11-30). Its address is in `backend/.env` on your computer. **Never read that file aloud, paste it
   into a chat, or commit it.** It is ignored by git on purpose.
2. A computer with Python 3.12 and Node 24 (the one where the project was built has Python 3.12.10 and Node 24.15.0), with `backend/.venv` made by
   `make backend-setup`. You will run the database steps from it, over the internet.
3. A host for the API (section 4) and a Vercel account.
4. A domain name is strongly advised (for example `app.yourname.example` for the site and `api.yourname.example` for the API). Without one the
   addresses the hosts give you work, but you cannot move to another host without changing what the site points to.
5. The git repository must hold the code you want to run. GitHub and the deployed site were older than this repository when this was written
   (`git log origin/main`): push first. This guide does not touch git.
6. A password manager, for the secrets in section 7. Do not keep them in a notes app or in email.

---

## 3. Decisions that come first

Make these before you build anything. They change what you do.

| Decision | Why it matters | What the repo says |
| --- | --- | --- |
| Who may use it first | Real students, or only you and friends? Under-18s bring the consent rules in section 22 | The knowledge graph is off for everyone until a yes, and must not be offered to minors until counsel decides (`docs/m12-plan.md`) |
| Do real exams run here | Exams are the part that must be most trusted | The exam pages work on a local server (two browsers, Chrome, 2026-12-01). They have never been used by a real candidate, with a screen reader, or on Supabase. Run a trial first, and do not serve the open `/v1` beside real exams |
| One API process or a separate compiler service | A taken-over API process holds every database password and can write any verdict (`backend/README.md`, "What proves that a result came from the worker?") | A separate compiler service was not built. It is your decision (section 22) |
| Switch the simulated polish off for real students | The "polish" in the writing subject is fixed rules with one deliberately unsafe rule, not an AI | `backend/README.md` says "The polish is simulated"; no switch to turn it off exists in the settings I read. **Not verified whether one exists elsewhere** |
| Whether to set the Claude key at all | See section 11: `/v1/parse` has no sign-in and would spend your key for anyone who can reach it | Never run against the real API |

---

## 4. Hosting options for the API

I have not tried any host and give no prices. **Check the host's own page for current prices and limits.** What the API needs from a host:

| Requirement | Why | How to check on a host's page |
| --- | --- | --- |
| Runs a Docker container, always on, Linux | The API keeps a clock and rate limits in memory; it is not a function that starts per request | "Container", "always on", "no scale to zero" |
| **Exactly one copy, never more** (set minimum and maximum to 1) | The exam clock, the rate limits and a small SQLite file live in one process. A second copy would keep a second clock and allow every limit again (`backend/README.md`, "Setup" and "Rate limits") | "Instances", "autoscaling", "max instances". Some hosts start a new copy before stopping the old one during an update: see section 14 |
| Memory you can set and see | Each compile starts a Node worker (up to 2 at once) and exports run Pandoc/Typst (up to 4 at once). Nobody has measured the memory of this on Linux | "Memory limit", "out of memory" behaviour |
| Secrets stored by the host, not in the image | Database passwords and the signing key | "Secrets", "environment variables" |
| HTTPS in front, with a certificate handled for you | The API itself speaks plain HTTP only. The site refuses an `http://` API address except on your own computer | "Custom domain", "TLS" |
| Can reach Supabase's session pooler on port 5432 over the internet, outbound | The API refuses port 6543 on purpose | "Outbound network" (normally open) |
| A way to run a health check on a path | Use `/v1/health` (does not touch the database) | "Health check" |
| Logs you can read, and ideally turn the request log down | Section 12 | "Logs" |
| Region near the Supabase region | Speed. The README's guess is that the database check "may take 15 to 60 minutes" from far away; it was never timed | Pick the same region as the Supabase project |

Kinds of host that can do this (named only as examples, none tested): a managed container platform (Fly.io, Render, Railway, Google Cloud Run,
AWS App Runner, Azure Container Apps) or one Linux machine you rent with Docker on it. A managed platform is less work; one rented machine gives you the
most control and the most chores (updates, firewall, restarts are yours). On any managed platform, find the setting that stops it adding a second
copy. Cloud Run, for example, has a "maximum instances" setting; I did not check what its default is.

Free tiers that go to sleep are **not** suitable: a sleep resets the clock and the limits and delays the first request.

---

## 5. The exact order for Supabase

Do all of this from your own computer first, before the API host exists. Open a terminal in the repository's `backend/` folder. These are the steps
of `backend/README.md` ("Supabase setup"), put into the order for a **new** install (the README is written as a story of milestones and says "also"
for each later role). **None of it has ever been run on Supabase.** It was run only on a local copy made to look like Supabase.

For a new install, the four SQL files must all be run before the migrations: migration 0003 stops until role 002 exists, 0004 until 003, 0005 until 004.

### Step 5.1 Make the roles: files 001 to 004

For each of `supabase/setup/001_scribe_roles.sql`, `002_scribe_compiler.sql`, `003_scribe_eraser.sql`, `004_scribe_exam.sql`, in that order:

1. Open the file in a text editor and read it. (Each starts with a comment saying what it does and does not do.)
2. In the Supabase dashboard open **SQL Editor**, new query, paste the whole file, **Run**.
3. Read the result. File 001 shows two rows with `may_sign_in` true and the next six columns false; 002, 003, 004 show one row each. If a file stops with
   "nothing was changed", read the message; nothing was.

What it does: makes five database roles with the least power each needs (`scribe_owner` for migrations, `scribe_app` for requests, `scribe_compiler`,
`scribe_eraser`, `scribe_exam`). It revokes nothing from Supabase's own roles.
Undo: run the matching `..._undo.sql` file, in the **opposite** order (004, 003, 002, 001). After the migrations have run, the undo of 001 also
deletes the whole `scribe` schema and every account in it.

### Step 5.2 Make the passwords

In `backend/`, in PowerShell:

    .venv/Scripts/python -m devtools.scram
    .venv/Scripts/python -m devtools.scram compiler
    .venv/Scripts/python -m devtools.scram eraser
    .venv/Scripts/python -m devtools.scram exam

Each writes a file under `backend/.scribe/` (ignored by git) with the clear passwords and prints `alter role ...` statements that hold only a
scrambled form. Paste each printed statement into the SQL Editor and run it. The first command makes two (owner and app); the other three, one each.
Do not type your own passwords: the program makes 192 random bits, and the SQL Editor may keep a history of what you run.

Check: each run ends without an error. Undo: `alter role scribe_app password null;` (and the same for each other role).

### Step 5.3 Download the CA certificate

Supabase dashboard, Database Settings, SSL Configuration, download the certificate. Put it in a folder with a plain name outside the repository (for
example `C:/certs/`). The API checks it is a real certificate file when it starts. Nothing to undo. Keep a second copy: you will give it to the
container (section 6).

### Step 5.4 Fill in `backend/.env` on your computer

Copy the lines from the password files. Use the **session pooler** address in the Connect dialog (host ending `pooler.supabase.com`, port **5432**).
The user name is `role.PROJECT_REF`. Fill in five addresses, one per role, in this shape (see `backend/README.md` step 4 for how to write a Windows
path and special characters):

    SCRIBE_DATABASE_URL=postgresql://scribe_app.PROJECT_REF:PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/certs/prod-ca.crt
    SCRIBE_MIGRATION_DATABASE_URL=postgresql://scribe_owner.PROJECT_REF:PASSWORD@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/certs/prod-ca.crt
    SCRIBE_COMPILER_DATABASE_URL=   (role scribe_compiler, same shape)
    SCRIBE_ERASER_DATABASE_URL=     (role scribe_eraser, same shape)
    SCRIBE_EXAM_DATABASE_URL=       (role scribe_exam, same shape)

Keep the `SUPABASE_URL` line. Do not set `SCRIBE_JWT_SECRET` or `SCRIBE_DEV_AUTH`. Then delete the password files from `backend/.scribe/` (the
passwords are now in `.env` and in your password manager).
How the program protects you: it refuses port 6543, refuses `sslmode=require` (it does not check who the server is), refuses two roles sharing a
name, and says which setting is wrong without printing its value.
Undo: remove the lines.

### Step 5.5 Run the migrations

    .venv/Scripts/python -m app.api_v1.migrate upgrade

It runs as `scribe_owner` and builds the tables. Success is: no output except Alembic's own lines, exit code 0. Undo: `... migrate downgrade base`
(deletes every account; an empty schema stays). **After real students exist, never run a downgrade without a backup you have proven you can restore**
(section 13).

### Step 5.6 The database check, `hosted_check`

With the API stopped and while **no real user exists** (it refuses to run when any table holds a row):

    $env:SCRIBE_HOSTED_CHECK="1"; .venv/Scripts/python -m devtools.hosted_check

It makes three random users with documents, tries to make each read the others', checks that the roles have exactly the powers they should, and
removes everything it made. It prints no address, password or token. It may take a long time over the internet (the README guesses 15 to 60 minutes;
it has never been timed). **Send the whole output back to whoever maintains this repository.** Until that output exists, "tested on Supabase" is
false. For the exam role it reads the catalog only; the attacks on exams need rows only a superuser can make, so they are not run there.
To check one real access token as well, set `SCRIBE_HOSTED_TOKEN` for that one run only (a token from a real sign-in; see section 8).
If it was killed midway, it says what it could not remove; otherwise run the undo of 5.1 and then 5.1 to 5.5 again while no real accounts exist.

### Step 5.7 Supabase Auth settings

In the dashboard under Authentication (menu names change: check the page):

1. Turn **off** anonymous sign-ins (SCRIBE refuses them anyway).
2. The site has **no sign-up page and no password-reset page** (searched `frontend/app`, `frontend/components`, `frontend/lib/auth`: no sign-up or
   reset wording found; not tried in a browser). So accounts are made by you in the dashboard (Users, add or invite). Decide how people will change a
   forgotten password; today there is no way in the site.
3. Set the site address (Site URL) to your Vercel address once you have it. Only matters for links in emails; not verified that SCRIBE uses any.
4. Check what email sender Supabase gives you by default and its limits (check the page). Real students may need your own email sender.
5. Do **not** add the schema `scribe` to the "exposed schemas" of Supabase's own data API, and do not run the grants shown on Supabase's page for
   custom schemas: they would open every student's rows to a role that bypasses row security (`backend/README.md`, table "What stays open there").
6. **Never copy the `service_role` key anywhere.** SCRIBE's API never has it and never needs it.

---

## 6. The API container, on Render

Recipe: `backend/Dockerfile`. Built and run on 2026-12-03 with Docker 29.8 on this computer (Linux container on Windows): Node 24.23,
Pandoc 3.9 and Typst 0.15.1 work inside it, and it runs as a user that cannot change its own code. **Not yet built on Render itself.**
Supabase's public root certificate (`backend/certs/supabase-root-2021.crt`, CN=Supabase Root 2021 CA, the same for every Supabase
project, valid until 2031-04-26) is inside the image at `/etc/scribe/supabase-root-2021.crt`. A Render Secret File was tried first:
the service, which runs as a user without rights, could not read it.

1. Render: sign in with GitHub and allow it to read the repository `ThePROgodYT/Scribe`.
2. **New > Blueprint**, pick the repository. Render reads `render.yaml` (repository root): one web service `scribe-api`, Docker, folder
   `backend/`, region Singapore, plan **free**, **one** instance, health check `/v1/health`, deploys only when you press the button.
   The free plan has 0.1 CPU and 512 MB and sleeps after 15 minutes without visitors (about a minute to wake: a free uptime
   pinger that opens `/v1/health` every 5 minutes keeps it awake). Measured in a container with those limits on 2026-12-03:
   a compile 4-9 s, a Word or PDF file about 8 s, at most 395 MB. So the blueprint also sets `SCRIBE_COMPILER_SECONDS=18`,
   `SCRIBE_COMPILER_WORKERS=1` and `SCRIBE_COMPILER_WAIT=6`. **For real exams use a paid size** (`0.5c-512mb` measured under
   1 s for everything) and remove those three settings.
3. It asks for the values marked `sync: false`. Fill them in from your `backend/.env`, with one change in the four database addresses:
   the end becomes `sslrootcert=/etc/scribe/supabase-root-2021.crt` (the path inside the container) instead of `C:/certs/...`.

   | Name | Value |
   | --- | --- |
   | `SUPABASE_URL` | as in `backend/.env` |
   | `SCRIBE_DATABASE_URL`, `SCRIBE_COMPILER_DATABASE_URL`, `SCRIBE_ERASER_DATABASE_URL`, `SCRIBE_EXAM_DATABASE_URL` | as in `backend/.env`, certificate path changed |
   | `SCRIBE_SIGNING_KEY` | a new key (section 7); keep a copy in a password manager |

   **Not** `SCRIBE_MIGRATION_DATABASE_URL`: that one stays on your computer.
4. Press **Manual Deploy** when the values are in.
5. Check: `https://<the service>.onrender.com/v1/health` lists Pandoc and Typst; `/api/v1/ready` answers 200 with five `ok`. A 503 names
   the check that failed: `database`, `role`, `migrations`, `row_security`, `auth`.
6. Tell the site where the API is: in Vercel, `NEXT_PUBLIC_SCRIBE_API_URL=https://<the service>.onrender.com`, then redeploy (section 9).
7. Check the log (section 12): it should hold no student words.

Undo: stop and delete the service. Nothing else holds state (the database is at Supabase).

---

## 7. Environment variables

Secret = never in git, never in the browser, never in a chat. "Set it where" is where the value lives.

### The API (set on the container host; never on Vercel)

| Name | Secret? | What breaks without it |
| --- | --- | --- |
| `SCRIBE_DATABASE_URL` (role `scribe_app`) | **Secret** (holds a password) | Every `/api/v1` call answers 503 `not_configured` |
| `SCRIBE_COMPILER_DATABASE_URL` (`scribe_compiler`) | **Secret** | No compiling, checking or editing by command (503); the rest works |
| `SCRIBE_ERASER_DATABASE_URL` (`scribe_eraser`) | **Secret** | No account can be closed (503); the rest works |
| `SCRIBE_EXAM_DATABASE_URL` (`scribe_exam`) | **Secret** | No exams (503 and `available: false`); the rest works |
| `SCRIBE_MIGRATION_DATABASE_URL` (`scribe_owner`) | **Secret, the strongest.** Set it on **your computer only**, not on the running API | Only migrations and `examiners grant` need it. Leaving it off the server keeps the power to change the schema away from a taken-over API (my advice; not verified that the server runs without it, though the settings code treats it as optional) |
| `SUPABASE_URL` | Public (not a secret) | Without it (and without the issuer and JWKS settings) the API cannot check tokens: `/ready` shows `auth: not configured` and sign-ins fail |
| `SCRIBE_JWT_ISSUER`, `SCRIBE_JWT_AUDIENCE`, `SCRIBE_JWKS_URL` | Public | Optional overrides. Audience is `authenticated` by default |
| `SCRIBE_JWT_SECRET` | **Secret.** Whoever has it can sign in as anyone | Only for an older Supabase project with a shared secret. Leave it out for a project that publishes keys (the JWKS) |
| `SCRIBE_API_CORS_ORIGINS` | Public | Whole origins of the site, comma separated, no wildcard, no path: `https://app.yourname.example`. Without the right one the browser blocks every call. Default is only `http://localhost:3000` |
| `SCRIBE_ENV` | Public | Leave it unset (means `production`). `development` allows the dev sign-in |
| `SCRIBE_DEV_AUTH` | **Must not be set** | Setting it in production is refused by the program (the API turns itself off with a clear error) |
| `SCRIBE_ENV_FILE` | Public | Set it to an empty value in the container so no `.env` file is looked for |
| `SCRIBE_SIGNING_KEY` | **Secret** | Base64 of 32 random bytes. Without it a **development key file is made** (`backend/.scribe/signing_key`) and a warning logged. It signs exam tokens and records: with a development key lost on every restart, signed exam records can no longer be checked |
| `SCRIBE_SIGNING_KEY_FILE` | Path | Only if you use a file instead; the value wins over the file |
| `SCRIBE_EXAMINER_SECRET` | **Secret** (16 characters or more) | Only for the older `/v1` examiner actions. Unset: they are all refused. Recommended: leave it unset |
| `SCRIBE_DB_PATH` | Path | The `/v1` SQLite file (default under `backend/.scribe/`). In a read-only container this needs a writable place, or the `/v1` trust layer fails |
| `SCRIBE_CORS_ORIGINS` | Public | CORS for `/v1` only. Default is local addresses. Leave default |
| `ANTHROPIC_API_KEY` | **Secret**; spends money | Without it the AI reading and `/v1/parse` answer 503 and everything else is unchanged. **See section 11 before setting it** |
| `SCRIBE_CLAUDE_MODEL`, `SCRIBE_CLAUDE_TIMEOUT_S`, `SCRIBE_MAX_PARSE_BYTES` | Public | Only if the key is set |
| `SCRIBE_NODE` | Path | Only when `node` is not on the path. The example puts it on the path |
| `SCRIBE_MAX_API_BYTES`, `SCRIBE_MAX_*`, `SCRIBE_PANDOC_TIMEOUT`, `SCRIBE_TYPST_TIMEOUT`, `SCRIBE_TOKEN_TTL_MINUTES` | Public | Tuning; defaults are in `backend/README.md` |

Not used on the server, do not set: `SCRIBE_LOCAL_PG`, `SCRIBE_LOCAL_PG_PORT`, `SCRIBE_TEST_PG18`, `SCRIBE_HOSTED_CHECK`, `SCRIBE_HOSTED_TOKEN`.

Database address rules the program enforces (it turns `/api/v1` off with a message naming the variable if broken): `sslmode=verify-full` or
`verify-ca`; the CA file must exist and be a certificate; port is not 6543; on the shared pooler the user is `role.PROJECT_REF`; each role is different.

### The site (set in Vercel, Project Settings, Environment Variables)

These reach the browser. **Never put a secret in a `NEXT_PUBLIC_` variable.** They are fixed into the build: after changing one, redeploy.

| Name | Secret? | What breaks without it |
| --- | --- | --- |
| `NEXT_PUBLIC_SCRIBE_API_URL` | Public | Must be `https://...`. Unset it falls back to `http://localhost:8000` and nothing works for visitors. An `http://` address (not on your computer) is refused by the site with a message |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | No sign-in (unless the development sign-in is on, which it must not be) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public by design (the "publishable" or "anon" key) | Same |
| `NEXT_PUBLIC_SCRIBE_DEV_AUTH` | **Must not be set** | If set to 1 the site offers the development sign-in. The API refuses it in production anyway, but do not tempt it |

---

## 8. First sign-in and the first account

1. Make your own user in the Supabase dashboard (Authentication, Users).
2. Open the site, sign in. The first call makes your row in SCRIBE's `users` table.
3. To get a token for the optional token check of step 5.6: use the browser's developer tools, or skip it. Not verified how best to get one.
4. Open the site's Settings and the Library: create a small test document, compile it, export it as Word and PDF, close the browser, open it
   again, find the document. That is the "create, edit, reload, find" check from M13.

### Making an examiner (not an API call)

Only you can do this, from your computer, with `SCRIBE_MIGRATION_DATABASE_URL` in `.env`:

    .venv/Scripts/python -m app.api_v1.examiners grant ACCOUNT_ID

`ACCOUNT_ID` is the user's id: the long id the API shows at `GET /api/v1/me`, which is the same as the user's id in Supabase's user list (the
standard meaning of a token's `sub`; not verified against a real Supabase token). The person must have signed in once, or it says so and stops.
Also `revoke` and `show`. Check: `show ACCOUNT_ID` prints "is an examiner". Undo: `revoke`. A revoked examiner can still pause, close, sign off and
read what they started. The exam pages of the site are at `/app/exam`.

---

## 9. The site on Vercel

**Your other Vercel project is named `frontend`. It must never be the target of any of this.** Make a **new** project with a different name
(for example `scribe-site`). When you run any Vercel command-line tool, first look at which project the folder is linked to (a `.vercel` folder in
`frontend/` or the repository root). The repository contains none today. If one appears, read the project name inside it before doing anything. Prefer the
dashboard's Import button over the command line for the first setup; it shows you the project name on the screen.

1. In Vercel, **Add New, Project**, pick the Git repository. Name it `scribe-site` (not `frontend`).
2. **Root Directory: `frontend`.** The site is in that folder.
3. **Turn on "Include source files outside of the Root Directory in the Build Step".** Why: a file in the site
   (`frontend/lib/scribe-core/index.ts`) imports types from `../../../web/src/core/...`. If the build cannot see `web/`, the type check fails.
   (The checked-in file `core.generated.js` means the build does not need to *run* the core build, but the type check reads `web/`. Not verified on Vercel.)
4. Framework: Next.js (detected). The package manager is pinned in `frontend/package.json` as `pnpm@12.3.4`; whether Vercel supports that exact
   version was not checked. If the build fails on the package manager, that is the first place to look.
5. Add the three public variables of section 7 for **Production** (and, if you want preview sites, separate values for Preview that point at a *test*
   API, never the real one).
6. Deploy. Check: the landing page opens; `/sign-in` opens; signing in works; `/demo` works with the API stopped (it makes no call).
7. Put your domain on the project (Domains tab) and wait for the certificate. Then set `SCRIBE_API_CORS_ORIGINS` on the API to that exact address and
   restart the API (section 10).

What the build does and does not do: `next.config.mjs` no longer ignores type errors (it only sets images unoptimized), so a type error stops the
build. The site makes no analytics call without consent (`docs/m12-plan.md`; the page code was not re-read for this guide).

Undo: in Vercel, remove the domain, then delete the project `scribe-site`. Do not delete anything named `frontend`.
Rollback of a bad release: Vercel's Deployments list lets you promote an older deployment (check the page).

---

## 10. CORS, HTTPS, and the address of each thing

- The API allows only the origins listed in `SCRIBE_API_CORS_ORIGINS`. No wildcard, no cookies. A preview URL of Vercel is a different origin: do **not**
  add preview addresses to the real API.
- The browser may read these answer headers (the API exposes them): `Content-Disposition`, `Retry-After`, `X-Content-SHA256`,
  `X-Scribe-Typed-Equations`. Not verified in a real browser through a real proxy.
- The API has no TLS. The host's front door must provide HTTPS and send plain HTTP only inside the host's own network to the container. Never publish the
  container's port 8000 directly to the internet.
- If the API sits behind a proxy, the proxy must not strip `Authorization` or `Idempotency-Key`, and must not cache `/api/v1`.
- Check: from the site, sign in, make a document. If the browser console shows a CORS error, the origin in the variable is not exactly the site's
  (scheme, host, no trailing slash).

---

## 11. What to close on the API

The API contains an older part, `/v1`, that **has no sign-in** for exports (CPU use, 12 MB bodies, 4 at a time) and for `/v1/parse`. `/v1/parse`
calls Claude with **your** key for anyone who can reach it (two at a time; each call at most 8 KB in, so slow but not free). The new site does not use
`/v1` at all.

Recommended, in this order of preference:
1. **Do not set `ANTHROPIC_API_KEY`** on the public API until the real-key run has happened and `/v1/parse` is closed or has a sign-in. Then both
   answer 503 and nothing is spent.
2. At the host's front door, block every path starting with `/v1` (and `/docs`, which lists every call) unless you really use `web/` signed sittings.
   Which hosts can do path blocking, and how, was not checked. If the host cannot, say so; this is then a known open door.
3. Leave `SCRIBE_EXAMINER_SECRET` unset.

---

## 12. Logs: no student words

The program's own logs were written not to contain document content (`backend/app/main.py`: "Document content is never logged"). The compiler
worker's error output is thrown away; the program logs only things like "compiler worker: timeout", a database error class, or "export: <format>".

**But the web server's own request log is not under the program's control.** `uvicorn` writes one line per request, with the path and the query string. The
document list search sends part of a title as `q=...` (`GET /api/v1/documents?q=...`). A title is the student's words. The host's front door may also
log full addresses. So:

1. Run the example's uvicorn with `--no-access-log` (the example does).
2. Check the host's own request logs for the query string and, if it records it, turn it off or shorten the time it is kept.
3. Do not turn on "log request bodies" anywhere.
4. Do not send logs to a third party until you have read what that party keeps.
5. After the first real use, search the logs once for a word you typed into a test title. If you can find it, fix it before real students use it.

Not verified: what log lines Pandoc/Typst or the Python libraries write on a failure in a container. Look at the logs during the tests of section 6.

---

## 13. Backups

The database holds everything: documents, the students' own words, exam answers. Nothing here has ever been restored from a backup.

1. In the Supabase dashboard find the backup settings. **What backups you get depends on the plan: check the Supabase page.** Ask: how often, how
   long they are kept, whether point-in-time recovery exists, who can restore, how long a restore takes.
2. A copy you make yourself: `pg_dump` run as `scribe_owner` would **not** work as you expect. The tables use forced row security, which holds the
   owner too, so such a dump would be refused or be missing rows (`backend/README.md`: a data migration run by the owner "changes no rows, without an
   error"). Only a role that bypasses row security (Supabase's own `postgres` role does) can dump everything. Not verified. Use Supabase's backups first.
3. **Restore once, to a new empty Supabase project or a branch, and open the site against it.** Until that is done, you do not have a backup, only a
   file. Write down the time it took.
4. A backup holds closed accounts' data until it expires (the closing-account page says so). Know how long your backups last.
5. Back up the signing key and its public key separately, in the password manager (section 14).

---

## 14. Keys, passwords and rotating them

| Secret | Where it lives | Rotate how | Undo / risk |
| --- | --- | --- | --- |
| Database passwords (five roles) | Host secrets; password manager | Make a new one with `devtools.scram ROLE`, run its `alter role` in the SQL Editor, update the host secret (and your `.env`), restart the API, check `/ready` | The old password stops working as soon as the SQL runs, so do the host update immediately after. Rotate one role at a time |
| Signing key `SCRIBE_SIGNING_KEY` | Host secrets; password manager | Make a new one: `python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"`. Set it, restart | Every unexpired exam token stops working, so **rotate only when no sitting is live**. Signed exam records made with the old key can only be checked with the old *public* key: before replacing, save the old public key (`GET /api/v1/exams/key` shows `kid` and `public_key`). How the code handles two keys at once was **not verified** |
| Supabase publishable key | Vercel | Supabase dashboard, then Vercel variable, then redeploy | Public by design; rotating is rarely needed |
| Supabase `service_role` key | **Nowhere.** SCRIBE never uses it | If it was ever copied somewhere, rotate it in Supabase now | It can read every row of every table |
| Supabase `postgres` password, dashboard login | Password manager | Supabase dashboard | Whoever has it can read all rows; protect the account with two-step sign-in |
| `ANTHROPIC_API_KEY` | Host secrets | Anthropic's console, then update the host | Set a spending limit there |
| Examiner secret (`/v1`) | Leave unset | | |

Never: put any of these in git, in `NEXT_PUBLIC_` variables, in a Dockerfile `ENV` line, in a chat or in a screenshot.
Check that nothing slipped in: `git log -p` search is for an engineer; at minimum, open `.gitignore` and confirm `.env` and `.scribe/` are listed (they are).

---

## 15. Monitoring

1. Pick an outside uptime watcher (many exist; check each page) and have it fetch `https://api.yourname.example/api/v1/ready` every few minutes, alerting
   on anything that is not 200. `/ready` runs a real database check each time, so do not call it every second.
2. For the host's own liveness check use `/v1/health` (cheap, no database).
3. Alert also on: the container restarting (the exam clock is in memory), memory near its limit, a rising count of the log words `compiler worker`
   (timeouts, crashes) and `database error`.
4. Watch Supabase's own database health page for connection counts. The API holds a small pool per role (5 for the main one in the README's wording);
   Supabase's session pooler allows a limited number (the README mentions 15 by default; not verified).
5. A monitor must never carry student data.

---

## 16. Rate limits behind a proxy (a known weakness)

Rate limits live in the memory of the one process, per user and per **connection address**. The program deliberately believes no `X-Forwarded-For`
header. Behind a host's proxy, the connection address is the proxy's, so **every user shares each per-address limit**. Per address, per minute:
`compile` 160, `export` 40, `edit` 960, `words` 240, `exam_words` 600, `sign_in` 20 (dev only); per ten minutes, `join` 40, `close` 20, `data` 24.
So 40 exports a minute is the limit for the *whole site*, and one class sharing the exam code step (40 per ten minutes) could be refused. The per-user
limits still tell people apart. A restart forgets all counts, and a second copy would allow everything again. Fixing this is a change to the core
(`limits.py`) and belongs to core-architect; **I did not change it.** Until then, keep the number of simultaneous users small or accept the shared limits.

---

## 17. Why exactly one process

- The exam clock is in the memory of the process; two processes would disagree about time left.
- Rate limits are in memory; two processes allow every limit twice.
- The older `/v1` part keeps a SQLite file and an in-memory idea of a live sitting.
- Compile and export slots (2 and 4 at once) are counted inside the process.

Consequences: never raise "workers" or "instances" above 1; know that a restart costs the candidate no time but is written to the record as
`clock_drift`; and a platform that starts the new copy before stopping the old one briefly has two. For updates use a "stop the old, then start
the new" setting if the host has one (check the page), and update only when no sitting is live.

---

## 18. Updating

Do these in a quiet hour, with no sitting live.

1. Check that the tests passed on the version you are about to ship (run by the people who work on the code; this guide does not run them).
2. **Take a backup now** (section 13). Note the current git commit and the image tag: that is what you roll back to.
3. If the new version has a new migration, run it from your computer: `.venv/Scripts/python -m app.api_v1.migrate upgrade` (also a new SQL setup file
   first, if the release notes list one). The README warns: "Migrate before starting this version of the service: ... on a database at 0004 all of
   `/api/v1` answers 503 `not_ready`." What the *old* service does on a *newer* database was not looked at.
4. Build the image, give it a new tag (never reuse a tag), push, and point the single service at it.
5. Check `/api/v1/ready` and `/v1/health`, then use the site for the small test of step 8.
6. Then redeploy the site if its code changed (the site and API contracts are matched by hand in the repository; deploy the API first).

---

## 19. Rolling back

- **The site:** promote the previous deployment in Vercel. Safe.
- **The API image:** point the service back at the previous tag. Safe only if the database was not migrated since. The database check
  (`/ready`'s `migrations`) says "behind or ahead" when the code and the database disagree, and then every call fails with 503 `not_ready`.
- **The database:** `migrate downgrade REVISION` is **destructive** (0005's downgrade deletes every exam and its record; the downgrade of 0001 deletes
  every account). With real data, the way back is a restore from a backup, never a downgrade, unless the maintainer says the particular downgrade
  is safe.
- Keep the previous image and the previous backup until the new version has run a week.

---

## 20. If something goes wrong

1. **Site up, sign-in fails:** check `/api/v1/ready`'s `auth`; check `NEXT_PUBLIC_SUPABASE_*`; check the browser console for CORS.
2. **Everything answers 503 `not_ready`:** read the five words in the body. `migrations: behind or ahead` is a version mismatch. `row_security:
   incomplete` means a safety check failed: **stop**, do not switch it off, ask the maintainer.
3. **A role password is wrong or leaked:** rotate that role (section 14).
4. **Someone may have seen students' data:** stop the API (set the service to zero or stop the container); do not delete logs; rotate the five database
   passwords, the signing key and any Anthropic key; look in Supabase's dashboard for unfamiliar sign-ins; write down times. Whether you must tell a
   regulator or the students, and how fast, is a question for counsel under the DPDP Act (the repository does not say; **not verified**).
5. **A student asks for erasure:** the site has "close account" (it is final and has no waiting period). It leaves the person's sign-in record at
   Supabase: delete that user in Authentication, Users. Backups keep the data until they expire. Exam rows are never erased (they are the examining
   body's record); the page says so.
6. **A sitting is live and the API restarts:** the candidate loses no time; the record notes `clock_drift`. Tell the examiner.
7. **Compile or export failing:** `GET /api/v1/compiler` and `/v1/health` show whether Node, Pandoc, Typst are found; the 503 `reason` names it.
8. **Bill suddenly high:** see cost drivers (next section); suspect `/v1/parse` and `/v1/exports` being used by strangers (section 11).

---

## 21. What drives the cost (no numbers; check each page)

- **Supabase:** the plan, database size, outbound data, and extras (backups with point-in-time recovery, an IPv4 address if you need a direct
  connection; the session pooler is the way this guide uses).
- **The API host:** memory and CPU of one always-on container. Memory is the thing to measure: compiling and exporting spawn extra processes.
- **Vercel:** the plan, traffic and build minutes. The demo pages and pitch assets in `docs/` are not part of the site build.
- **Claude API:** only if you set the key; paid per use, set a limit at Anthropic.
- **Email sending:** the sign-in emails, if you outgrow Supabase's default.
- **The domain.**
- **Human costs, likely larger than the machines:** paid screen-reader testers, a Tamil teacher's review, a penetration test, legal review of the consent text
  and of minors, a proper support route.

---

## 22. Do not go live until

Tick each. Until every item is ticked, call it a pilot with people who know it is one.

- [ ] **A verified Supabase run.** Steps 5.1 to 5.7 done, `hosted_check` output read by the maintainer, `/api/v1/ready` 200, and one real Supabase
      token checked (the real tokens, claims and the JWKS have never met this code).
- [ ] **A Linux run.** The whole test suite on Linux, and the container built and run. Several things have only ever run on Windows: the process limits
      (on other systems "there is only the heap limit"), the 0600 permission on the key file, the Node `--permission` flags (tried on Windows only),
      PDF fonts.
- [ ] **Memory limits for the container** set from a measurement, with the compile (2 at once) and export (4 at once) limits tried together.
- [ ] **The compiler-service decision made:** keep one process (accepting that a taken-over API holds every role's password) or build the separate
      service. Write the decision down.
- [ ] **Simulated polish off for real students**, or clearly labelled and accepted. It is fixed rules with one unsafe rule on purpose.
- [ ] **Account closing asks again for the password.** Today nothing asks: whoever has the token can close the account for good
      (`backend/README.md`). This needs a change; it is a core and frontend task.
- [ ] **Consent text and the rules for minors reviewed by a lawyer.** SCRIBE stores no age. The knowledge graph must not be offered to under-18s
      until counsel decides (`docs/m12-plan.md`, "Minors"). The knowledge-graph notice text itself, the processor/controller role (blueprint section 16
      says B2B with SCRIBE as processor is cleaner for minors), and the lawful-guardian rule for people with a disability all need counsel.
- [ ] **A privacy policy** that matches what the system really does (this repository has none; the notice texts in the app are not a policy).
- [ ] **Screen-reader testing with blind users**, following `docs/accessibility-audit-plan.md`. Nothing here has been run with a screen reader.
- [ ] **A Tamil teacher's review** of the Tamil physics glossary and sentences (marked "needs teacher review" and never reviewed) and of the Tamil
      PDF output (never exercised).
- [ ] **A load test** with the one process: concurrent compile, export and exam words, with the shared-address rate limits of section 16 in place.
- [ ] **A backup restored once** (section 13).
- [ ] **A penetration test** by someone independent: the row-level security attack list is the project's own tests only, never an outside attack.
- [ ] The `/v1` open door closed or accepted (section 11), `ANTHROPIC_API_KEY` decision made.
- [ ] Logs checked for student words (section 12).
- [ ] The exam pages exist if you intend real exams. They do not today.
- [ ] Other browsers and real phones tried (only one headless Chrome/Edge was used).

PDF fonts: Tamil and Hindi PDFs need system fonts; `backend/README.md` says to install `fonts-noto` on Linux. The example installs a Noto package;
whether it covers Tamil and Devanagari was not verified.
