# SCRIBE export service (M9)

FastAPI service that turns an `ExportDoc` into a real `.docx` (Word equations, OMML) or a `.pdf`.
Pandoc (bundled by `pypandoc_binary`) builds the DOCX and the Typst source; the `typst` PyPI package
compiles the PDF. Nothing else is needed on the machine.

## Setup

From the repo root (Windows and Unix):

    make backend-setup        # creates backend/.venv and installs backend/requirements.txt
    make backend              # http://127.0.0.1:8000
    make test                 # web + backend tests (make backend-test for backend only)

Without make:

    cd backend
    python -m venv .venv
    .venv/Scripts/python -m pip install -r requirements.txt     # Windows (use .venv/bin/python on Unix)
    .venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
    .venv/Scripts/python -m pytest -q

Always bind to `127.0.0.1`. There is no authentication; do not expose it on a public interface.
Interactive API docs: http://127.0.0.1:8000/docs

## API

- `GET /v1/health` reports the pandoc and typst versions.
- `POST /v1/exports` with `{"format": "docx" | "pdf", "doc": ExportDoc}` returns the file bytes with
  `Content-Type`, `Content-Disposition` and `X-Content-SHA256` (hex SHA-256 of the body).
- Errors are RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, `code`.
  Codes: `unparseable` (422, a math block cannot become an equation; names the block),
  `validation_error` (422), `invalid_image` (422), `svg_not_supported` (422), `unsupported_glyphs` (422,
  PDF only), `unsafe_content` (422), `payload_too_large` (413), `export_timeout` (504), `busy` (503),
  `export_failed` (500). (`checker_timeout` is reserved for the maths checkers.)

Environment: `SCRIBE_CORS_ORIGINS` (comma list; default is only `http://localhost:5173` and
`http://localhost:4173`), the limits below (`SCRIBE_MAX_*`) and `SCRIBE_PANDOC_TIMEOUT` /
`SCRIBE_TYPST_TIMEOUT`.

## Limits (defaults)

Request body 12 MB; 2000 blocks; 2000 inlines per paragraph; 500 list items; 500 table rows and
20 columns; 1,000,000 characters of text; 5000 characters of TeX per equation; 20 images, each at most
4 MB decoded, 8000 px per side, 25 MP. Pandoc 20 s, Typst 30 s, 4 concurrent exports. Unknown fields
are rejected.

## Behaviour and safety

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

## Known limits

- PDF fonts come from the machine. Tamil and Hindi render with system fonts (Nirmala UI on Windows,
  Noto on Linux; install `fonts-noto` there). Missing glyphs are detected from font cmap tables and
  fail with `unsupported_glyphs`; characters in Latin/Greek/Cyrillic/punctuation/maths-operator ranges
  are assumed covered and not checked, and shaping quality is not verified. The check does not apply to
  DOCX (Word substitutes fonts).
- PDF is tagged with title, language and image alt text, but PDF/UA conformance is not claimed (Typst
  would require alt text on every equation). `alt` on math blocks is accepted but not yet embedded.
- Text extraction from PDFs of Indic scripts is lossy by nature (glyph based); visual output is correct.
- No SymPy, policy tokens, documents API or database: later milestones.
