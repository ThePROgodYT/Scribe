"""The /v1 trust endpoints: reading requests strictly, and nothing else. What they do is in service.py."""
from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from .canonical import MAX_REQUEST_DEPTH, JsonError, dumps_ascii, loads
from .citations import is_int
from .errors import invalid
from .service import Auth, Service

router = APIRouter(prefix="/v1")
MAX_TEXT = 100_000
MAX_KEY = 128
_once = threading.Lock()


class Json(Response):
    media_type = "application/json"

    def __init__(self, content: Any, status_code: int = 200):
        super().__init__(dumps_ascii(content).encode("ascii"), status_code=status_code, headers={"Cache-Control": "no-store"})


def service(request: Request) -> Service:
    st = request.app.state
    with _once:  # two services would mean two clocks
        if getattr(st, "trust", None) is None:
            st.trust = Service.from_env()
        return st.trust


async def body(request: Request) -> Any:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise invalid("The body must be application/json.")
    raw = await request.body()
    try:
        return loads(raw, MAX_REQUEST_DEPTH) if raw else {}
    except JsonError as e:
        raise invalid(str(e)) from None


def auth(request: Request) -> Auth:
    h = request.headers
    return Auth(h.getlist("x-scribe-policy"), h.getlist("x-scribe-examiner"), h.getlist("x-scribe-document-key"))


def idempotency_key(request: Request) -> str:
    keys = request.headers.getlist("idempotency-key")
    if len(keys) != 1 or not 1 <= len(keys[0]) <= MAX_KEY or not (keys[0].isascii() and keys[0].isprintable()):
        raise invalid("This call needs one Idempotency-Key of 1 to 128 printable ASCII characters.")
    return keys[0]


# --- field checks: they name the field and never quote its value -----------------------------------
Check = Callable[[Any], bool]


def text(limit: int = 300, empty: bool = False) -> Check:
    return lambda v: isinstance(v, str) and len(v) <= limit and (empty or bool(v))


def number(v: Any) -> bool:
    return type(v) in (int, float)


def count(low: int, high: int) -> Check:
    return lambda v: is_int(v) and low <= v <= high


def one_of(*options: str) -> Check:
    return lambda v: isinstance(v, str) and v in options


def optional(c: Check) -> Check:
    return lambda v: v is None or c(v)


def fields(b: Any, need: dict[str, Check], may: dict[str, Check] | None = None, where: str = "body") -> dict[str, Any]:
    may = may or {}
    if not isinstance(b, dict):
        raise invalid(f"{where}: must be an object")
    if b.keys() - need.keys() - may.keys():
        raise invalid(f"{where}: unknown field")
    for k in need:
        if k not in b:
            raise invalid(f"{where}.{k}: missing")
    for k, v in b.items():
        if not (need.get(k) or may[k])(v):
            raise invalid(f"{where}.{k}: not a legal value")
    return b


BY = {"by": text(200)}
QUESTION_NEED = {"text": text(20_000), "module": text(50)}
QUESTION_MAY = {"number": optional(text(20)), "marks": optional(number)}

Svc = Depends(service)
Body = Depends(body)
Who = Depends(auth)
Key = Depends(idempotency_key)


async def _run(fn: Callable[..., Any], *args: Any, status: int = 200) -> Json:
    """SQLite and SymPy block, so they run off the event loop."""
    return Json(await run_in_threadpool(fn, *args), status)


# --- keys ------------------------------------------------------------------------------------------
@router.get("/keys")
async def keys(svc: Service = Svc):
    return await _run(svc.public_key)


# --- documents -------------------------------------------------------------------------------------
@router.post("/documents")
async def create_document(b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"mode": one_of("practice", "scribe", "assessment")})
    return await _run(svc.create_document, b["mode"], who, status=201)


@router.get("/documents/{did}")
async def read_document(did: str, request: Request, who: Auth = Who, svc: Service = Svc):
    at = request.query_params.get("at_seq")
    if at is not None and not (at.isascii() and at.isdigit() and len(at) < 10):
        raise invalid("at_seq must be a whole number")
    return await _run(svc.read_document, did, who, None if at is None else int(at))


@router.get("/documents/{did}/audit")
async def document_audit(did: str, who: Auth = Who, svc: Service = Svc):
    return await _run(svc.document_audit, did, who)


@router.post("/documents/{did}/utterances")
async def add_utterance(did: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"text": text(MAX_TEXT), "client_seq": count(1, 2 ** 53 - 1)},
           {"input_layer": one_of("L1", "L2", "L3", "L4"), "input_source": text(200), "kind": one_of("dictation", "command", "answer")})
    full = {"text": b["text"], "client_seq": int(b["client_seq"]), "input_layer": b.get("input_layer", "L1"),
            "input_source": b.get("input_source", "keyboard text"), "kind": b.get("kind", "dictation")}
    return await _run(svc.add_utterance, did, full, who, status=202)


@router.post("/documents/{did}/ops")
async def apply_ops(did: str, b: Any = Body, who: Auth = Who, key: str = Key, svc: Service = Svc):
    fields(b, {"base_seq": count(0, 10 ** 9), "ops": lambda v: isinstance(v, list)})
    return await _run(svc.apply, did, int(b["base_seq"]), b["ops"], key, who)


@router.post("/documents/{did}/undo")
async def undo(did: str, b: Any = Body, who: Auth = Who, key: str = Key, svc: Service = Svc):
    fields(b, {"base_seq": count(0, 10 ** 9), "count": count(1, 50)})
    return await _run(svc.undo, did, int(b["base_seq"]), int(b["count"]), key, who)


@router.post("/documents/{did}/verify")
async def verify(did: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    return await _run(svc.verify, did, b, who)


# --- exam sessions -----------------------------------------------------------------------------------
@router.post("/exam-sessions")
async def create_session(b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"title": text(300), "mode": text(20), "baseMinutes": number, "questions": lambda v: isinstance(v, list) and len(v) <= 100},
           {"examiningBody": text(300, empty=True), "compensatoryMinutes": optional(number), "candidate": text(200, empty=True)})
    for i, q in enumerate(b["questions"]):
        fields(q, QUESTION_NEED, QUESTION_MAY, f"body.questions.{i}")
    paper = {"examiningBody": "", **{k: v for k, v in b.items() if k != "candidate"}}
    return await _run(svc.create_session, paper, b.get("candidate", ""), who, status=201)


@router.get("/exam-sessions/{sid}")
async def read_session(sid: str, who: Auth = Who, svc: Service = Svc):
    return await _run(svc.read_session, sid, who)


@router.post("/exam-sessions/{sid}/tokens")
async def issue_token(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"role": one_of("candidate", "examiner")})
    return await _run(svc.issue_token, sid, b["role"], who, status=201)


@router.patch("/exam-sessions/{sid}/paper")
async def edit_paper(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY, {"title": text(300), "examiningBody": text(300, empty=True), "baseMinutes": number,
                   "compensatoryMinutes": optional(number), "mode": text(20)})  # mode is accepted so it can be refused by name
    patch = {k: v for k, v in b.items() if k != "by"}
    return await _run(svc.examiner_act, sid, who, "edit_paper", {"by": b["by"], "patch": patch})


@router.post("/exam-sessions/{sid}/questions")
async def add_question(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {**BY, **QUESTION_NEED}, QUESTION_MAY)
    q = {k: v for k, v in b.items() if k != "by"}
    return await _run(svc.examiner_act, sid, who, "add_question", {"by": b["by"], "question": q})


@router.patch("/exam-sessions/{sid}/questions/{qid}")
async def edit_question(sid: str, qid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY, {**QUESTION_NEED, **QUESTION_MAY})
    patch = {k: v for k, v in b.items() if k != "by"}
    return await _run(svc.examiner_act, sid, who, "edit_question", {"by": b["by"], "id": qid, "patch": patch})


@router.post("/exam-sessions/{sid}/questions/{qid}:remove")
async def remove_question(sid: str, qid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY)
    return await _run(svc.examiner_act, sid, who, "remove_question", {"by": b["by"], "id": qid})


@router.post("/exam-sessions/{sid}/questions/{qid}:approve")
async def approve_question(sid: str, qid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY)
    return await _run(svc.examiner_act, sid, who, "approve", {"by": b["by"], "id": qid})


@router.post("/exam-sessions/{sid}:start")
async def start(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY)
    return await _run(svc.examiner_act, sid, who, "start", b)


@router.post("/exam-sessions/{sid}:pause")
async def pause(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {**BY, "reason": text(500)})
    return await _run(svc.examiner_act, sid, who, "pause", b)


@router.post("/exam-sessions/{sid}:resume")
async def resume(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY)
    return await _run(svc.examiner_act, sid, who, "resume", b)


@router.post("/exam-sessions/{sid}:extend")
async def extend(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {**BY, "minutes": number, "reason": text(500)})
    return await _run(svc.examiner_act, sid, who, "extend", b)


@router.post("/exam-sessions/{sid}:submit")
async def submit(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"step": one_of("request", "confirm", "cancel")})
    return await _run(svc.submit, sid, b["step"], who)


@router.post("/exam-sessions/{sid}:sign-off")
async def sign_off(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, BY)
    return await _run(svc.sign_off, sid, b["by"], who)


@router.post("/exam-sessions/{sid}/integrity")
async def integrity(sid: str, b: Any = Body, who: Auth = Who, svc: Service = Svc):
    fields(b, {"kind": text(40)}, {"detail": text(300, empty=True)})
    return await _run(svc.integrity, sid, b["kind"], b.get("detail", ""), who)


@router.get("/exam-sessions/{sid}/audit")
async def session_audit(sid: str, who: Auth = Who, svc: Service = Svc):
    return await _run(svc.session_audit, sid, who)


@router.get("/exam-sessions/{sid}/bundle")
async def bundle(sid: str, who: Auth = Who, svc: Service = Svc):
    return await _run(svc.bundle, sid, who)
