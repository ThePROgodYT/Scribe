"""The one door to an AI. Without a key there is none, and everything else works.

A provider reads words that the compiler could not. What it answers is data: it is checked by the compiler, stored as held, and becomes
part of a document only when the student picks it, as T4 by an AI proposal, never checked. Nothing is sent without the student's request
for that one object (compile_routes.py).
"""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Protocol

from ..errors import ProblemError
from ..parse import claude
from .errors import ApiError


@dataclass(frozen=True)
class Proposal:
    candidates: list[Any]  # unchecked trees
    model: str | None


class Provider(Protocol):
    def read(self, words: str, language: str) -> Proposal:
        """How to read these words, or an ApiError that quotes nothing."""


class Claude:
    """The call of /v1/parse, with its limits. First run against the real API on 2026-12-03 (Render, through the site)."""

    def __init__(self, key: str):
        self._key = key

    def read(self, words: str, language: str) -> Proposal:
        if not claude.sdk_installed():
            raise ApiError("ai_unavailable", "The anthropic package is not installed in this service.", reason="sdk_missing")
        try:
            got = asyncio.run(claude.ask(words, language, self._key))
        except ProblemError as e:
            raise ApiError("ai_unavailable", e.detail, reason=e.extra.get("reason") or e.code) from None
        # the compiler takes readings as {"ast": tree} (web/src/core/reading.ts); claude.ask gives the trees themselves. Without this
        # wrapping every real answer was refused as "no reading SCRIBE can use" (found on 2026-12-03, the first call to the real API).
        return Proposal([{"ast": c} for c in got.candidates], got.model)
