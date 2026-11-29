"""RFC 9457 problem+json errors."""
from __future__ import annotations

from typing import Any


class ProblemError(Exception):
    def __init__(self, status: int, code: str, title: str, detail: str, **extra: Any):
        super().__init__(detail)
        self.status = status
        self.code = code
        self.title = title
        self.detail = detail
        self.extra = extra

    def body(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "type": f"https://scribe.local/problems/{self.code}",
            "title": self.title,
            "status": self.status,
            "detail": self.detail,
            "code": self.code,
        }
        out.update(self.extra)
        return out


def unparseable(where: str, tex: str, **extra: Any) -> ProblemError:
    return ProblemError(
        422, "unparseable", "Maths could not be converted",
        f"{where}: the TeX could not be converted to a Word/Typst equation. "
        "Nothing was exported, so no literal TeX is shipped in its place.",
        tex=tex[:200], **extra,
    )
