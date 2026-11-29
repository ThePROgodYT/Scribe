.PHONY: test web-test backend-test sql-test dev typecheck backend-setup backend-deps backend

# Python used to create the venv. Override on Windows if needed: make backend-setup PY="py -3.12"
PY ?= python
# The venv interpreter lives in Scripts/ on Windows and bin/ on Unix. This is resolved when make parses
# the file, so backend-setup re-invokes make once the venv exists. Recipes avoid sh-only syntax so they
# also work when make runs them through cmd.exe.
VENV_PY := $(firstword $(wildcard backend/.venv/Scripts/python.exe backend/.venv/bin/python))
BPY := $(CURDIR)/$(VENV_PY)
need_venv = $(if $(VENV_PY),,$(error No backend/.venv yet. Run: make backend-setup))

test: web-test backend-test

web-test:
	cd web && npx vitest run

backend-test:
	$(need_venv)
	cd backend && "$(BPY)" -m pytest -q

# Optional: the Supabase migration on an in-process Postgres (PGlite). Downloads one npm package the first time.
sql-test:
	cd supabase/tests && npm ci && npm test

typecheck:
	cd web && npx tsc --noEmit

dev:
	cd web && npm run dev

backend-setup:
	cd backend && $(PY) -m venv .venv
	$(MAKE) backend-deps

backend-deps:
	$(need_venv)
	"$(BPY)" -m pip install -r backend/requirements.txt

# Bound to loopback only. Do not expose this service on a public interface. One process only: a second worker
# would keep a second exam clock. Exam calls also need SCRIBE_EXAMINER_SECRET (see backend/README.md).
backend:
	$(need_venv)
	cd backend && "$(BPY)" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
