"""Refusals of /api/v1, in the problem+json shape of the rest of the service. None of them quotes a value or a token."""
from __future__ import annotations

from typing import Any

from ..errors import ProblemError

_STATUS = {
    "unauthenticated": (401, "Sign in first"),
    "account_closed": (403, "This account is closed"),
    "exam_in_progress": (403, "An exam is in progress"),
    "exam_refused": (409, "Not now"),
    "connected_elsewhere": (409, "This exam is open on another device or page"),
    "exams_unavailable": (503, "Exams are not available here"),
    "policy_forbidden": (403, "Not allowed"),
    "not_found": (404, "Not found"),
    "stale_base": (409, "Your edit is based on an older version"),
    "in_bin": (409, "This document is in the bin"),
    "not_in_bin": (409, "This document is not in the bin"),
    "nothing_to_undo": (409, "Nothing to undo"),
    "nothing_to_redo": (409, "Nothing to redo"),
    "idempotency_key_reused": (409, "This Idempotency-Key was used for another request"),
    "limit_reached": (422, "A limit was reached"),
    "command_refused": (422, "SCRIBE did not do this"),
    "confirmation_needed": (409, "Please confirm"),
    "consent_needed": (409, "The knowledge graph is off"),
    "stale_notice": (409, "The notice has changed"),
    "defence_refused": (422, "There is nothing to ask"),
    "unparseable": (422, "Maths could not be converted"),
    "unsupported_glyphs": (422, "No installed font can draw some characters"),
    "unsafe_content": (422, "Content cannot be exported safely"),
    "export_unavailable": (503, "This format is not available"),
    "export_failed": (500, "Export failed"),
    "export_timeout": (504, "Export timed out"),
    "erasing_unavailable": (503, "Accounts cannot be erased here"),
    "rate_limited": (429, "Too many calls"),
    "ai_unavailable": (503, "The AI reading is not available"),
    "compiler_unavailable": (503, "The words could not be worked on"),
    "internal_error": (500, "Unexpected error"),
    "not_configured": (503, "Not configured"),
    "not_ready": (503, "Not ready"),
    "database_unavailable": (503, "The database cannot be reached"),
    "auth_unavailable": (503, "Sign-in cannot be checked"),
    "busy": (503, "Busy"),
}


class ApiError(ProblemError):
    def __init__(self, code: str, detail: str, headers: dict[str, str] | None = None, **extra: Any):
        status, title = _STATUS[code]
        super().__init__(status, code, title, detail, **extra)
        self.headers = headers


def unauthenticated(reason: str) -> ApiError:
    detail = {"missing": "This call needs an access token.", "expired": "The access token has expired."}
    return ApiError("unauthenticated", detail.get(reason, "The access token is not valid."), {"WWW-Authenticate": "Bearer"}, reason=reason)


def in_exam_now() -> ApiError:
    return ApiError("exam_in_progress", "An exam is in progress for this account (its own sitting, or one that it runs), so this is closed until the sitting was submitted or closed.")


def not_configured(reason: str) -> ApiError:
    return ApiError("not_configured", "Accounts are not configured on this server.", reason=reason)
