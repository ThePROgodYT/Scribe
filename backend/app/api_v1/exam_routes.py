"""The endpoints of exams. What they do is in exams.py; backend/README.md ("Exams") is the contract.

An examiner's authority is their account and its grant; nothing a client sends can make one. A candidate's calls during a sitting carry the policy
token of `connect` besides the sign-in. No endpoint of practice is reachable from here, and while an account sits an exam none of them works.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BeforeValidator, Field, StrictBool, field_validator

from ..trust.api import Json
from ..trust.exam import INTEGRITY, SystemClock
from ..trust.keys import KeyError_, Signer, load_signer
from ..trust.service import DATA_DIR, Auth
from . import accounts
from .document_routes import Key, _Body, _query
from .documents import path_id
from .errors import ApiError
from .exams import NOTICE, NOTICE_VERSION, Exams
from .payloads import _whole, exact_text, one_line
from .routes import Api, Body, The, Who, no_exam_credentials, rate, read


def no_examiner_secret(request: Request) -> None:
    """The secret of /v1 opens nothing here."""
    if "x-scribe-examiner" in request.headers:
        raise ApiError("policy_forbidden", "Exam credentials are not accepted here.", reason="exam_credentials")


router = APIRouter(prefix="/api/v1/exams", dependencies=[Depends(no_exam_credentials), Depends(rate)])
sitting = APIRouter(prefix="/api/v1/exams", dependencies=[Depends(no_examiner_secret), Depends(rate)])  # the candidate's calls, with the policy token


class Kit:
    """One clock, one key and one boot for the process: two clocks would be two exams."""

    def __init__(self, signer: Signer | None, clock: Any = None, boot: str | None = None):
        self.signer, self.clock = signer, clock or SystemClock()
        self.boot = boot or self.clock.boot

    @classmethod
    def from_env(cls) -> Kit:
        try:  # the key of /v1: a record is the server's, whichever API made it
            return cls(load_signer(os.environ.get("SCRIBE_SIGNING_KEY"), Path(os.environ.get("SCRIBE_SIGNING_KEY_FILE") or DATA_DIR / "signing_key")))
        except KeyError_:
            return cls(None)


_once = threading.Lock()


def _kit(api: Api) -> Kit:
    with _once:
        if api.exam_kit is None:
            api.exam_kit = Kit.from_env()
        return api.exam_kit


def _e(api: Api, who: Any) -> Exams:
    return Exams(api.exam_db, who.user_id, _kit(api), api.exam_compiler)


def _account(api: Api, who: Any) -> None:
    """The account's row, made on the first call; a closed account is refused."""
    with api.db.user_session(who.user_id, in_exam=True) as s:
        accounts.get_user(s, who)


def _sid(v: str) -> str:
    return str(path_id(v))


def policy(request: Request) -> Auth:
    return Auth(request.headers.getlist("x-scribe-policy"), [], [])


Token = Annotated[Auth, Depends(policy)]


# --- bodies ----------------------------------------------------------------------------------------------------------------
def _number(v: Any) -> Any:
    if type(v) not in (int, float) or v != v:
        raise ValueError("a number")
    return int(v) if v == int(v) else v


By = Annotated[str, one_line(200)]
Reason = Annotated[str, one_line(500)]
Minutes = Annotated[Any, BeforeValidator(_number)]
Module = Literal["maths", "physics", "music", "code", "writing"]
QText = exact_text(20000, 1)


def _base(v: Any) -> Any:
    if not 0 < v <= 600:
        raise ValueError("more than 0 and at most 600 minutes")
    return v


def _extra(v: Any) -> Any:
    if v is not None and not 0 <= v <= 600:
        raise ValueError("0 to 600 minutes")
    return v


class Question(_Body):
    text: QText  # type: ignore[valid-type]
    module: Module
    number: Annotated[str, one_line(20)] | None = None
    marks: Minutes | None = None

    @field_validator("marks")
    @classmethod
    def _marks(cls, v: Any) -> Any:
        if v is not None and not 0 <= v <= 10000:
            raise ValueError("0 to 10000")
        return v


class NewExam(_Body):
    title: Annotated[str, one_line(300)]
    examining_body: Annotated[str, one_line(300, 0)] = ""
    mode: Literal["scribe", "assessment"]
    base_minutes: Minutes
    compensatory_minutes: Minutes | None = None
    candidate: Annotated[str, one_line(200, 0)] = ""
    questions: Annotated[list[Question], Field(max_length=50)] = []

    _b = field_validator("base_minutes")(_base)
    _c = field_validator("compensatory_minutes")(_extra)


class Act(_Body):
    by: By


class Why(Act):
    reason: Reason


class Extend(Why):
    minutes: Minutes

    @field_validator("minutes")
    @classmethod
    def _m(cls, v: Any) -> Any:
        if not 0 < v <= 600:
            raise ValueError("more than 0 and at most 600 minutes")
        return v


class Paper(Act):
    title: Annotated[str, one_line(300)] | None = None
    examining_body: Annotated[str, one_line(300, 0)] | None = None
    base_minutes: Minutes | None = None
    compensatory_minutes: Minutes | None = None  # null: by the rule

    @field_validator("base_minutes")
    @classmethod
    def _bb(cls, v: Any) -> Any:
        return v if v is None else _base(v)

    _c = field_validator("compensatory_minutes")(_extra)


class AddQuestion(Act, Question):
    pass


class EditQuestion(Act):
    text: QText | None = None  # type: ignore[valid-type]
    module: Module | None = None
    number: Annotated[str, one_line(20)] | None = None
    marks: Minutes | None = None

    _m = field_validator("marks")(Question._marks.__func__)  # type: ignore[attr-defined]


class Invite(_Body):
    hours: Annotated[int, BeforeValidator(_whole), Field(ge=1, le=336)] = 72


class Join(_Body):
    code: Annotated[str, Field(min_length=1, max_length=60)]


class Ready(_Body):
    notice_version: Annotated[str, Field(max_length=40)]
    understood: Literal[True]


class Connect(_Body):
    take_over: StrictBool = False


class Words(_Body):
    text: exact_text(20000, 1)  # type: ignore[valid-type]
    client_seq: Annotated[int, BeforeValidator(_whole), Field(ge=1, le=2**31 - 1)]
    as_command: StrictBool = False
    input_layer: Literal["L1", "L2", "L3", "L4"] = "L1"
    input_source: Annotated[str, one_line(200)] = "keyboard text"

    @field_validator("text")
    @classmethod
    def _something(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("something besides spaces")
        return v


class Submit(_Body):
    step: Literal["request", "confirm", "cancel"]


class Integrity(_Body):
    kind: Literal["focus_lost", "focus_regained", "offline", "online", "input_source_changed"]
    detail: Annotated[str, one_line(300, 0)] = ""


assert set(Integrity.model_fields["kind"].annotation.__args__) == set(INTEGRITY)  # type: ignore[union-attr]


def _question(q: Question) -> dict[str, Any]:
    return {k: v for k, v in q.model_dump().items() if v is not None and k != "by"}


# --- what there is -----------------------------------------------------------------------------------------------------------
@router.get("")
def status(api: The, who: Who) -> Json:
    out: dict[str, Any] = {"available": False, "reason": None, "notice": NOTICE, "modules": list(Module.__args__), "modes": ["scribe", "assessment"],  # type: ignore[attr-defined]
                           "limits": {"questions": 50, "base_minutes": 600, "total_minutes": 1200, "word_characters": 20000, "hours_after_start": 24}}
    if problem := api.exam_problem():
        return Json({**out, "reason": problem, "examiner": False, "sitting": None, "exams": []})
    e = _e(api, who)
    with e.repo.write() as tx:
        examiner = tx.is_examiner()
        now = tx._all("select l.exam_id from scribe.exam_locks l where l.user_id = :u and l.until > now()", u=who.user_id)
    return Json({**out, "available": True, "compiler": api.exam_compiler.problem() is None, "examiner": examiner, "sitting": str(now[0]["exam_id"]) if now else None, "exams": e.listed()})


@router.get("/key")
def key_(api: The, who: Who) -> Json:
    return Json(_e(api, who).public_key())


@router.get("/{exam}")
def get(exam: str, api: The, who: Who) -> Json:
    return Json(_e(api, who).read(_sid(exam)))


# --- the examiner --------------------------------------------------------------------------------------------------------------
@router.post("")
def create(api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(NewExam, data)
    _account(api, who)
    paper = {"title": p.title, "examiningBody": p.examining_body, "mode": p.mode, "baseMinutes": p.base_minutes, "questions": [_question(q) for q in p.questions],
             **({} if p.compensatory_minutes is None else {"compensatoryMinutes": p.compensatory_minutes})}
    new, out = _e(api, who).create(key, data, paper, p.candidate)
    return Json(out, 201 if new else 200)


@router.patch("/{exam}/paper")
def edit_paper(exam: str, api: The, who: Who, data: Body) -> Json:
    p = read(Paper, data)
    names = {"title": "title", "examining_body": "examiningBody", "base_minutes": "baseMinutes", "compensatory_minutes": "compensatoryMinutes"}
    patch = {names[k]: getattr(p, k) for k in p.model_fields_set if k != "by" and (getattr(p, k) is not None or k == "compensatory_minutes")}
    return Json(_e(api, who).examiner_does(_sid(exam), "edit_paper", {"by": p.by, "patch": patch}))


@router.post("/{exam}/questions")
def add_question(exam: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(AddQuestion, data)
    return Json(_e(api, who).examiner_does(_sid(exam), "add_question", {"by": p.by, "question": _question(p)}, key), 201)


@router.patch("/{exam}/questions/{question}")
def edit_question(exam: str, question: str, api: The, who: Who, data: Body) -> Json:
    p = read(EditQuestion, data)
    return Json(_e(api, who).examiner_does(_sid(exam), "edit_question", {"by": p.by, "id": question, "patch": {k: getattr(p, k) for k in p.model_fields_set if k != "by"}}))


@router.post("/{exam}/questions/{question}/remove")
def remove_question(exam: str, question: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "remove_question", {"by": read(Act, data).by, "id": question}))


@router.post("/{exam}/questions/{question}/approve")
def approve(exam: str, question: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "approve", {"by": read(Act, data).by, "id": question}))


@router.post("/{exam}/invite")
def invite(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).invite(_sid(exam), read(Invite, data).hours), 201)


@router.post("/{exam}/start")
def start(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "start", {"by": read(Act, data).by}))


@router.post("/{exam}/pause")
def pause(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "pause", read(Why, data).model_dump()))


@router.post("/{exam}/resume")
def resume(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "resume", {"by": read(Act, data).by}))


@router.post("/{exam}/extend")
def extend(exam: str, api: The, who: Who, data: Body, key: Key) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "extend", read(Extend, data).model_dump(), key))


@router.post("/{exam}/close")
def close(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).examiner_does(_sid(exam), "close", read(Why, data).model_dump()))


@router.post("/{exam}/sign-off")
def sign_off(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).sign_off(_sid(exam), read(Act, data).by))


@router.get("/{exam}/log")
def log(exam: str, api: The, who: Who) -> Json:
    return Json(_e(api, who).log(_sid(exam)))


@router.get("/{exam}/record")
def record(exam: str, api: The, who: Who) -> Json:
    return Json(_e(api, who).record(_sid(exam)))


@router.get("/{exam}/script")
def script(exam: str, api: The, who: Who) -> Json:
    return Json(_e(api, who).script(_sid(exam)))


# --- the candidate ---------------------------------------------------------------------------------------------------------------
@router.post("/join")
def join(api: The, who: Who, data: Body) -> Json:
    p = read(Join, data)
    _account(api, who)
    e = _e(api, who)
    return Json(e.read(e.join(p.code)))


@router.post("/{exam}/ready")
def ready(exam: str, api: The, who: Who, data: Body) -> Json:
    if read(Ready, data).notice_version != NOTICE_VERSION:
        raise ApiError("stale_notice", "The notice has changed. Read it again.", notice=NOTICE)
    return Json(_e(api, who).ready(_sid(exam)))


@router.post("/{exam}/connect")
def connect(exam: str, api: The, who: Who, data: Body) -> Json:
    return Json(_e(api, who).connect(_sid(exam), read(Connect, data).take_over))


@sitting.get("/{exam}/questions/{question}")
def get_question(exam: str, question: str, request: Request, api: The, who: Who, token: Token) -> Json:
    _query(request)
    return Json(_e(api, who).question(_sid(exam), question, token))


@sitting.post("/{exam}/questions/{question}/words")
def words(exam: str, question: str, api: The, who: Who, data: Body, token: Token) -> Json:
    return Json(_e(api, who).words(_sid(exam), question, read(Words, data).model_dump(), token))


@sitting.post("/{exam}/submit")
def submit(exam: str, api: The, who: Who, data: Body, token: Token) -> Json:
    return Json(_e(api, who).submit(_sid(exam), read(Submit, data).step, token))


@sitting.post("/{exam}/integrity")
def integrity(exam: str, api: The, who: Who, data: Body, token: Token) -> Json:
    p = read(Integrity, data)
    return Json(_e(api, who).integrity(_sid(exam), p.kind, p.detail, token))
