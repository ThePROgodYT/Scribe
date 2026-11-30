"""POST /v1/parse. Every refusal comes before any call, and nothing in a request can turn one into a call."""
from __future__ import annotations

import re
from typing import Any

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from ..trust.api import Json, body, fields, optional, service, text
from ..trust.errors import forbidden, invalid
from ..trust.policy import require_cap
from ..trust.service import Auth, Service
from . import claude

router = APIRouter(prefix="/v1")
MAX_WORDS = 1000
_LANG = re.compile(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}")
EXAM_HEADERS = ("x-scribe-policy", "x-scribe-examiner")


def no_exam_headers(request: Request) -> None:
    if any(h in request.headers for h in EXAM_HEADERS):
        raise forbidden("An exam credential cannot be used to ask Claude.", reason="exam_credential_on_practice")


@router.get("/parse")
async def parse_status():
    """Whether a call could be made. Asked before any of the student's words are sent here."""
    problem = claude.missing()
    return Json({"service": "scribe-parse", "available": problem is None, "reason": problem.extra["reason"] if problem else None,
                 "detail": problem.detail if problem else None, "model": claude.model()[:80], "modes": ["practice"], "subjects": ["maths"]})


@router.post("/parse", dependencies=[Depends(no_exam_headers)])
async def parse(request: Request, b: Any = Depends(body), svc: Service = Depends(service)):
    if not isinstance(b, dict) or b.get("mode") != "practice":
        raise forbidden("Claude is never asked outside practice mode.", reason="mode")
    require_cap(b["mode"], "content_proposals", "Asking Claude")
    fields(b, {"mode": text(20), "text": text(MAX_WORDS)},
           {"lang": optional(lambda v: isinstance(v, str) and _LANG.fullmatch(v) is not None), "document_id": optional(text(100))})
    words = b["text"].strip()
    try:
        words.encode("utf-8")
    except UnicodeEncodeError:
        words = ""
    if not words:
        raise invalid("body.text: not a legal value")
    who = Auth([], [], request.headers.getlist("x-scribe-document-key"))
    await run_in_threadpool(svc.require_no_exam, b.get("document_id"), who)
    r = await claude.ask(words, b.get("lang"))
    # no spans: the model does not say which words a node came from, so the source of every node is the whole utterance
    return Json({"candidates": [{"ast": ast} for ast in r.candidates], "dropped": r.dropped, "model": r.model,
                 "transform": "T4", "actor": "ai_proposal", "verdict": "unchecked", "provenance": "whole_utterance"})
