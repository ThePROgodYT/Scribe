"""SCRIBE backend: exports (M9), the trust layer (M10), the optional Claude parse path (M11) and accounts and documents (M12, M13, /api/v1). Run: uvicorn app.main:app --host 127.0.0.1 --port 8000

Document content is never logged: no request bodies, no pandoc/typst stderr, no exception text
containing student input.
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import unicodedata
from urllib.parse import quote

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import tools
from .api_v1.cors import RoutedCORS
from .api_v1.compile_routes import router as compile_router
from .api_v1.document_routes import router as documents_router
from .api_v1.routes import router as api_v1_router
from .config import LIMITS, cors_origins
from .errors import ProblemError
from .export import export
from .models import ExportRequest
from .parse.api import router as parse_router
from .trust.api import router as trust_router
from .trust.repo import StorageRefused

PROBLEM = "application/problem+json"

app = FastAPI(title="SCRIBE backend", version="0.2.0", docs_url="/docs", redoc_url=None)

app.add_middleware(  # these rules are for /v1; /api/v1 has its own (api_v1/cors.py)
    RoutedCORS,
    allow_origins=cors_origins(),
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "X-Scribe-Policy", "X-Scribe-Examiner", "X-Scribe-Document-Key", "Idempotency-Key"],
    expose_headers=["Content-Disposition", "X-Content-SHA256"],
    max_age=600,
)


class ProblemResponse(JSONResponse):
    """ASCII on the wire, so a lone surrogate echoed in a field name cannot break the error itself."""
    media_type = PROBLEM

    def render(self, content) -> bytes:
        return json.dumps(content, ensure_ascii=True, allow_nan=False).encode("ascii")


def problem(status: int, code: str, title: str, detail: str, **extra) -> JSONResponse:
    return ProblemResponse(ProblemError(status, code, title, detail, **extra).body(), status_code=status)


class _TooLarge(Exception):
    pass


class BodyLimitMiddleware:
    """Reject oversized bodies by Content-Length, and while streaming when it is absent or lies."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT", "PATCH"):
            return await self.app(scope, receive, send)
        path = scope["path"]
        limit = (LIMITS.max_request_bytes if path.startswith("/v1/exports")
                 else LIMITS.max_parse_bytes if path.startswith("/v1/parse") else LIMITS.max_api_bytes)
        declared = dict(scope["headers"]).get(b"content-length")
        too_big = problem(413, "payload_too_large", "Request too large",
                          f"Request body is larger than {limit} bytes.")
        if declared and declared.isdigit() and int(declared) > limit:
            return await too_big(scope, receive, send)
        seen = 0
        exceeded = False

        async def limited():
            nonlocal seen, exceeded
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > limit:
                    exceeded = True
                    raise _TooLarge()
            return msg

        replaced = False

        async def guarded_send(m):
            # FastAPI turns a failed body read into its own 400; report the real cause instead.
            nonlocal replaced
            if exceeded:
                if not replaced:
                    replaced = True
                    await too_big(scope, receive, send)
                return
            await send(m)

        try:
            await self.app(scope, limited, guarded_send)
        except _TooLarge:
            if not replaced:
                await too_big(scope, receive, send)


app.add_middleware(BodyLimitMiddleware)


@app.exception_handler(ProblemError)
async def _problem(_: Request, e: ProblemError):
    return ProblemResponse(e.body(), status_code=e.status, headers=getattr(e, "headers", None))


@app.exception_handler(RequestValidationError)
async def _validation(_: Request, e: RequestValidationError):
    errors = []
    for err in e.errors()[:20]:
        # Report where and why, never the offending value (it is student content).
        errors.append({"loc": [str(p) for p in err.get("loc", ())][:12], "msg": str(err.get("msg", ""))[:200],
                       "type": err.get("type")})
    first = errors[0] if errors else {"loc": [], "msg": "invalid request"}
    where = ".".join(first["loc"][1:]) or "body"
    return problem(422, "validation_error", "Request validation failed", f"{where}: {first['msg']}",
                   errors=errors)


@app.exception_handler(StarletteHTTPException)
async def _http(_: Request, e: StarletteHTTPException):
    codes = {404: "not_found", 405: "method_not_allowed", 415: "unsupported_media_type"}
    return problem(e.status_code, codes.get(e.status_code, "http_error"), "HTTP error", str(e.detail))


@app.exception_handler(RecursionError)
async def _deep(_: Request, e: RecursionError):
    return problem(422, "validation_error", "Request validation failed", "JSON is nested too deeply.")


@app.exception_handler(StorageRefused)
async def _storage(_: Request, e: StorageRefused):
    # A database trigger stopped a write that the validators had let through.
    return problem(403, "policy_forbidden", "Not allowed", "The database refused this write.", reason="storage_refused")


@app.exception_handler(Exception)
async def _unexpected(request: Request, e: Exception):
    # Deliberately no message and no traceback: they could quote document content.
    if not request.url.path.startswith("/v1/exports"):
        return problem(500, "internal_error", "Unexpected error", "The call failed and nothing was stored.")
    return problem(500, "export_failed", "Export failed", "Unexpected error while exporting.")


_slots = threading.BoundedSemaphore(LIMITS.max_concurrent)


def _filename(title: str, ext: str) -> tuple[str, str]:
    ascii_ = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_).strip("-._")[:60] or "document"
    return f"{slug}.{ext}", f"{quote(title[:80].strip() or 'document')}.{ext}"


@app.get("/v1/health")
def health():
    pandoc_version, api = tools.pandoc_info()
    return {"status": "ok", "pandoc": {"version": pandoc_version, "api_version": api},
            "typst": tools.typst_info()}


app.include_router(trust_router)
app.include_router(parse_router)
app.include_router(api_v1_router)
app.include_router(documents_router)
app.include_router(compile_router)


@app.post("/v1/exports")
def create_export(req: ExportRequest):
    if not _slots.acquire(blocking=False):
        raise ProblemError(503, "busy", "Export service busy", "Too many exports in progress; retry shortly.")
    try:
        res = export(req.doc, req.format)
    finally:
        _slots.release()
    plain, utf8 = _filename(req.doc.title, res.ext)
    return Response(
        res.data, media_type=res.content_type,
        headers={
            "Content-Disposition": f'attachment; filename="{plain}"; filename*=UTF-8\'\'{utf8}',
            "X-Content-SHA256": hashlib.sha256(res.data).hexdigest(),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
