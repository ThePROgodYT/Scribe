# SCRIBE API container. One process, Python 3.12, Node 24 for the compiler worker, Pandoc and Typst (inside the pinned Python
# packages). Holds no .env, no secret, no tests, no certificate: everything secret comes from the host at run time.
#
# Build (from backend/):   docker build -t scribe-api .
# Run locally, for a test:
#   docker run --rm -p 127.0.0.1:8000:8000 --env-file <file with the variables below> scribe-api
# On Render: Docker runtime, root directory backend/, ONE instance, health check path /v1/health. See docs/deployment.md.
#
# Variables (docs/deployment.md, section 7): SUPABASE_URL, SCRIBE_DATABASE_URL, SCRIBE_COMPILER_DATABASE_URL,
# SCRIBE_ERASER_DATABASE_URL, SCRIBE_EXAM_DATABASE_URL (each ending ?sslmode=verify-full&sslrootcert=/etc/scribe/supabase-root-2021.crt),
# SCRIBE_API_CORS_ORIGINS, SCRIBE_SIGNING_KEY. Never SCRIBE_MIGRATION_DATABASE_URL (run migrations from your own computer),
# never SCRIBE_DEV_AUTH. ANTHROPIC_API_KEY only after docs/deployment.md, section 11.
#
# One process: do NOT add --workers and do NOT let the host start a second copy (the exam clock and the rate limits are in
# its memory). Memory was not measured on Linux: start with 2 GB and watch for out-of-memory kills.

# Both images pinned by digest (pulled 2026-12-03: python 3.12-slim-bookworm, node 24.23.0-bookworm-slim).
FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS node

FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS builder
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /build
COPY requirements.txt .
# requirements.txt ends with "# Tests only" and the test tools, including pixeltable-pgserver (PostgreSQL binaries, large).
# The running service needs none of them: drop everything from that line on. Versions stay exactly as pinned in the file.
# (anthropic stays: the optional Claude path imports it. Whether the service starts without it was not checked.)
RUN python -m venv /opt/venv \
 && sed '/^# Tests only/,$d' requirements.txt > runtime-requirements.txt \
 && /opt/venv/bin/pip install -r runtime-requirements.txt
# Not done, and worth doing: a hash-locked requirements file (pip install --require-hashes) so that a changed package on
# the index cannot get in.

FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64 AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/venv/bin:$PATH \
    HOME=/tmp \
    TMPDIR=/tmp \
    SCRIBE_ENV_FILE=

# Root-only setup: a few system packages, no recommended extras, lists removed. The package versions are the distribution's
# (not pinned here; pin them for a real build if the host's policy needs it).
#   ca-certificates : Python's own trust store (the Supabase CA is separate, below)
#   libstdc++6      : the Node binary below needs it (it is probably already there: not verified)
#   fonts-noto-core : fonts for Tamil and Hindi in PDFs (backend/README.md says "install fonts-noto"; whether this package
#                     name covers Tamil and Devanagari was NOT verified; check with a Tamil export before relying on it)
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libstdc++6 fonts-noto-core \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 scribe \
 && useradd --system --uid 10001 --gid scribe --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin scribe

# Node 24 (24 is the version the compiler was tested with; 22.13 is the oldest with --permission). Only the program, not npm.
COPY --from=node /usr/local/bin/node /usr/local/bin/node

COPY --from=builder /opt/venv /opt/venv

# The code, copied by name (never "COPY . ."), so a stray .env or .scribe folder cannot get in even without a .dockerignore.
# Owned by root and not writable by the service.
WORKDIR /app
COPY app ./app
COPY compiler ./compiler
COPY migrations ./migrations
# Supabase's public root certificate (CN=Supabase Root 2021 CA, shared by every Supabase project, valid until 2031-04-26). In the
# database addresses: sslrootcert=/etc/scribe/supabase-root-2021.crt. Readable by the service's user, unlike a host's secret file may be.
COPY certs/supabase-root-2021.crt /etc/scribe/supabase-root-2021.crt

# The one writable folder for the older /v1 part (its data is lost on a restart unless a disk is mounted here). Empty on purpose.
RUN mkdir -p /app/.scribe && chown scribe:scribe /app/.scribe && chmod 0700 /app/.scribe && chmod 0444 /etc/scribe/supabase-root-2021.crt

USER 10001:10001
EXPOSE 8000

# Liveness only: /v1/health does not touch the database. Readiness, with its five checks, is /api/v1/ready.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3   CMD ["sh", "-c", "python -c \"import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/v1/health' % os.environ.get('PORT', '8000'), timeout=4)\""]

# One process. The port is the host's PORT (Render sets it), else 8000. --no-access-log: a title search is sent as ?q=...
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1 --no-access-log"]
