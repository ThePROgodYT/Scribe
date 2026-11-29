"""Refusals. `reason` mirrors the TypeScript PolicyError code; the HTTP `code` is the build-spec list."""
from __future__ import annotations

from typing import Any

from ..errors import ProblemError

_STATUS = {
    "policy_forbidden": (403, "Not allowed"),
    "stale_base": (409, "Your edit is based on an older version"),
    "ambiguous_reference": (422, "Which one is meant?"),
    "session_closed": (423, "The exam is not open for input"),
    "validation_error": (422, "Request validation failed"),
    "not_found": (404, "Not found"),
    "payload_too_large": (413, "Request too large"),
    "busy": (503, "Busy"),
}


class Refusal(ProblemError):
    def __init__(self, code: str, detail: str, **extra: Any):
        if code == "ungrounded":  # a kind of policy refusal: not a separate wire code
            code, extra = "policy_forbidden", {"reason": "ungrounded", **extra}
        status, title = _STATUS[code]
        super().__init__(status, code, title, detail[:300], **extra)

    @property
    def reason(self) -> str:
        return self.extra.get("reason", self.code)


def forbidden(detail: str, **extra: Any) -> Refusal:
    return Refusal("policy_forbidden", detail, **extra)


def invalid(detail: str, **extra: Any) -> Refusal:
    return Refusal("validation_error", detail, **extra)
