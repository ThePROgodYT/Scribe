"""CORS for the two APIs, kept apart: /v1 keeps its rules, and only /api/v1 takes the Authorization header and the new origins."""
from __future__ import annotations

from typing import Any

from fastapi.middleware.cors import CORSMiddleware

from .settings import Settings, SettingsError

PREFIX = "/api/v1"


def _origins() -> list[str]:
    try:
        return Settings.load().cors_origins
    except SettingsError:  # the endpoints say so too; nothing is opened meanwhile
        return []


class RoutedCORS:
    """Takes the rules of /v1, as CORSMiddleware would. No credentials (cookies) in either."""

    def __init__(self, app: Any, **v1: Any):
        self._v1 = CORSMiddleware(app, **v1)
        self._api = CORSMiddleware(app, allow_origins=_origins(), allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
                                   allow_headers=["Content-Type", "Authorization", "Idempotency-Key", "X-Scribe-Policy"], expose_headers=["Content-Disposition", "Retry-After", "X-Content-SHA256", "X-Scribe-Typed-Equations"], max_age=600)

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        path = scope.get("path", "")
        mine = path == PREFIX or path.startswith(PREFIX + "/")
        await (self._api if mine else self._v1)(scope, receive, send)
