"""The compiler's endpoints of /api/v1. What they do is in compiled.py; backend/README.md is the contract.

Practice work only, like the documents themselves: an exam credential is refused, and an AI is asked nothing while a sitting is open on
this service. Nothing here submits, marks or corrects. A refusal is in words and leaves everything as it was.
"""
from __future__ import annotations

import time
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy import text

from ..trust.api import Json, service
from ..trust.service import Auth, Service
from . import compiled
from .compiled import Compiled, Tail, current, has_reader
from .compiler import MAX_INPUT, SECONDS, SUBJECTS, WORKERS
from .document_routes import Based, Key, _query, mine
from .documents import Documents, not_found, path_id
from .errors import ApiError
from .payloads import exact_text, invalid
from .routes import Body, The, Who, no_exam_credentials, rate, read

router = APIRouter(prefix="/api/v1", dependencies=[Depends(no_exam_credentials), Depends(rate)])

Command = exact_text(1000, 1)


class Edit(Based):
    text: Command  # type: ignore[valid-type]
    confirm: bool = False


class Answer(Based):
    reading: Literal[1, 2] | None = None
    text: exact_text(200, 1) | None = None  # type: ignore[valid-type]


class Lock(Based):
    on: bool


class Decision(Based):
    decision: Literal["accept", "reject", "restore"]
    reading: Annotated[int, Field(ge=1, le=3)] | None = None


class AskAi(Based):
    send_to_ai: bool  # the student's yes, for these words, this time


def _c(api: Any, who: Any) -> Compiled:
    return Compiled(api.db, api.compiler_db, api.compiler, who.user_id)


def _whole(data: Any, *names: str) -> Any:
    """JSON numbers arrive as floats."""
    return {k: int(v) if k in names and type(v) is float and v == v and abs(v) < 100 and v == int(v) else v for k, v in data.items()} if isinstance(data, dict) else data


def _show(api: Any, who: Any, doc: UUID, done: compiled.Written | None, status: int = 200, **more: Any) -> Json:
    with mine(api, who) as d:
        out = {"document": d.get(doc), "compilation": compiled.compilation(compiled.look(d.s, who.user_id, doc), api.compiler.engine)}
    return Json({**out, "changed": done.changed if done else [], "rechecked": done.rechecked if done else [], **more}, status)


@router.get("/compiler")
def status(api: The, who: Who) -> Json:
    problem = api.compiler_problem()
    return Json({"available": problem is None, "reason": problem, "engine": api.compiler.engine, "subjects": list(SUBJECTS), "stages": [],
                 "limits": {"seconds": SECONDS, "at_once": WORKERS, "input_bytes": MAX_INPUT, "command_characters": 1000},
                 "ai": {"available": api.provider is not None, "reason": None if api.provider else "no_api_key"}})


# --- compile and check -----------------------------------------------------------------------------------------

@router.post("/documents/{doc}/compile")
def compile_(doc: str, api: The, who: Who, data: Body) -> Json:
    p, at, t = read(Based, data), path_id(doc), time.monotonic()
    with mine(api, who):  # the account
        pass
    done = _c(api, who).compile(at, p.base_version)
    return _show(api, who, at, done, took_ms=round((time.monotonic() - t) * 1000))


@router.post("/documents/{doc}/validate")
def validate(doc: str, api: The, who: Who, data: Body) -> Json:
    p, at = read(Based, data), path_id(doc)
    with mine(api, who):
        pass
    return _show(api, who, at, _c(api, who).validate(at, p.base_version))


@router.get("/documents/{doc}/compilation")
def get_compilation(doc: str, api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json(compiled.compilation(compiled.look(d.s, who.user_id, path_id(doc)), api.compiler.engine))


@router.post("/documents/{doc}/lock")
def lock(doc: str, api: The, who: Who, data: Body) -> Json:
    p, at = read(Lock, data), path_id(doc)
    with mine(api, who) as d:
        d.change(at, p.base_version, {"semantic_lock": p.on})
    return _show(api, who, at, None)


# --- one object -------------------------------------------------------------------------------------------------

def _object(doc: str, obj: str, api: Any, who: Any) -> tuple[compiled.Seen, dict[str, Any]]:
    with mine(api, who) as d:
        it = compiled.look(d.s, who.user_id, path_id(doc))
    return it, compiled.one(it, path_id(obj))


def _from_words(o: dict[str, Any]) -> str:
    if not o["air"]:
        raise ApiError("command_refused", "You made or changed this object by hand, so SCRIBE does not read it from your words. Change it directly.", reason="by_hand")
    return o["air"]["key"]


@router.post("/documents/{doc}/objects/{obj}/edit")
def edit(doc: str, obj: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, request = read(Edit, data), _c(api, who), ["edit", doc, obj, data]
    at = path_id(doc)
    if c.seen_before(key, request):
        return _show(api, who, at, None)
    it, o = _object(doc, obj, api, who)
    current(it, p.base_version)
    new, done = c.give(it, key, request, [Tail(p.text, "command", f"object|{_from_words(o)}")], "edited", o["id"], p.confirm)
    return _show(api, who, at, done, 201 if new else 200)


@router.post("/documents/{doc}/objects/{obj}/answer")
def answer(doc: str, obj: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, request = read(Answer, _whole(data, "reading")), _c(api, who), ["answer", doc, obj, data]
    if (p.reading is None) == (p.text is None):
        raise invalid(("body",), "either reading or text")
    at = path_id(doc)
    if c.seen_before(key, request):
        return _show(api, who, at, None)
    it, o = _object(doc, obj, api, who)
    current(it, p.base_version)
    said = p.text or ("first" if p.reading == 1 else "second")
    new, done = c.give(it, key, request, [Tail(said, "answer", f"answer|{_from_words(o)}", "words" if p.text else "button")], "answered", o["id"])
    return _show(api, who, at, done, 201 if new else 200)


@router.get("/documents/{doc}/objects/{obj}/speech")
def speech(doc: str, obj: str, request: Request, api: The, who: Who) -> Json:
    level = _query(request, "level").get("level", "brief")
    if level not in compiled.SPEECH_LEVELS:
        raise invalid(("query", "level"), "one of " + ", ".join(compiled.SPEECH_LEVELS))
    return Json(compiled.speech(_object(doc, obj, api, who)[1], level))


@router.get("/documents/{doc}/objects/{obj}/provenance")
def provenance(doc: str, obj: str, api: The, who: Who) -> Json:
    return Json(compiled.provenance(*_object(doc, obj, api, who)))


# --- changes of wording, and what an AI suggested ------------------------------------------------------------------

@router.get("/documents/{doc}/transformations")
def transformations(doc: str, api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json({"items": compiled.transformations(compiled.look(d.s, who.user_id, path_id(doc)))})


@router.post("/documents/{doc}/polish")
def polish(doc: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, request, at = read(Based, data), _c(api, who), ["polish", doc, data], path_id(doc)
    if c.seen_before(key, request):
        return _show(api, who, at, None)
    with mine(api, who) as d:
        it = current(compiled.look(d.s, who.user_id, at), p.base_version)
    if it.subject != "humanities":
        raise ApiError("command_refused", "Only writing can be polished.", reason="no_reader")
    new, done = c.give(it, key, request, [Tail("polish my answer", "command", None, "button")], "decided", must_change=False)
    return _show(api, who, at, done, 201 if new else 200)


@router.post("/documents/{doc}/transformations/{tid}/decision")
def decide(doc: str, tid: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, request, at = read(Decision, _whole(data, "reading")), _c(api, who), ["decide", doc, tid, data], path_id(doc)
    if c.seen_before(key, request):
        return _show(api, who, at, None)
    with mine(api, who) as d:
        it = current(compiled.look(d.s, who.user_id, at), p.base_version)
    if tid.startswith("ai-"):
        return _decide_reading(c, it, api, who, tid, p, key, request)
    if p.reading is not None:
        raise invalid(("body", "reading"), "only for an AI's reading")
    found = next((x for x in it.compilation["result"].get("changes", []) if x["id"] == tid), None) if it.compilation and it.compilation["state"] == it.state else None
    if found is None:
        raise not_found()
    say = found["decide"].get(p.decision)
    if say is None:
        raise ApiError("command_refused", f"This change is {found['status']}, so it cannot be decided that way.", reason="not_open")
    new, done = c.give(it, key, request, [Tail(say["text"], "command", say["about"], "button")], "decided", found.get("object_id"), must_change=False)
    return _show(api, who, at, done, 201 if new else 200)


def _decide_reading(c: Compiled, it: compiled.Seen, api: Any, who: Any, tid: str, p: Decision, key: str, request: Any) -> Json:
    rid = path_id(tid.removeprefix("ai-"))
    shown = next((x for x in compiled.transformations(it) if x["id"] == tid), None)
    if shown is None:
        raise not_found()
    if p.decision not in shown["decisions"]:
        raise ApiError("command_refused", f"This reading is {shown['status']}, so it cannot be decided that way.", reason="not_open")
    if p.decision == "reject":
        with api.compiler_db.user_session(who.user_id) as s:
            def work(*_: Any) -> None:
                w = compiled.Writer(s, who.user_id, it, c.compiler.engine)
                w.lock()
                s.execute(text("update scribe.readings set status = 'rejected' where user_id = :u and id = :r"), {"u": who.user_id, "r": rid})
                s.execute(text("update scribe.documents set words_read = words_read where user_id = :u and id = :d"), {"u": who.user_id, "d": it.doc})
            new, _, _ = Documents(s, who.user_id).once(key, request, it.doc, work)
        return _show(api, who, it.doc, None, 201 if new else 200)
    if p.reading is None or p.reading > len(shown["readings"]):
        raise invalid(("body", "reading"), f"a number from 1 to {len(shown['readings'])}")
    said = ("first", "second", "third")[p.reading - 1]
    new, done = c.give(it, key, request, [Tail(said, "answer", f"reading|{rid}|{p.reading}", "button")], "answered", shown["object_id"])
    return _show(api, who, it.doc, done, 201 if new else 200)


@router.post("/documents/{doc}/objects/{obj}/ai")
def ask_ai(doc: str, obj: str, api: The, who: Who, data: Body, key: Key, svc: Annotated[Service, Depends(service)]) -> Json:
    """Sends the unread words of one object to the provider. The readings that come back are held."""
    p, c, request, at = read(AskAi, data), _c(api, who), ["ai", doc, obj, data], path_id(doc)
    with mine(api, who) as d:
        it = compiled.look(d.s, who.user_id, at)  # what is not mine is not there, whatever else this call would be refused for
    if not any(x["id"] == obj for x in it.objects) and not c.seen_before(key, request):  # a repeat is answered although the object is gone since
        raise not_found()
    if not p.send_to_ai:
        raise invalid(("body", "send_to_ai"), "true, when the student has said that these words may be sent")
    svc.require_no_exam(None, Auth([], [], []))  # whatever the request says, not while a sitting is open here
    if api.provider is None:
        raise ApiError("ai_unavailable", "No AI is set up here. Everything else works without one.", reason="no_api_key")
    if c.seen_before(key, request):
        return _show(api, who, at, None)
    it, o = _object(doc, obj, api, who)
    current(it, p.base_version)
    words = ((o["air"] or {}).get("node") or {}).get("payload", {}).get("text")
    if not has_reader(it) or it.subject != "mathematics" or not o["air"] or o["air"]["node"].get("type") != "text.raw" or not isinstance(words, str):
        raise ApiError("command_refused", "An AI is only asked about unread words in mathematics.", reason="not_unread")
    if len(words) > 1000:
        raise ApiError("command_refused", "These words are longer than 1000 characters, so they were not sent.", reason="too_long")
    if any(r["object_key"] == o["air"]["key"] and r["status"] == "held" for r in it.readings):
        raise ApiError("command_refused", "Readings of these words are already waiting for your decision.", reason="already_held")
    got = api.provider.read(words, it.language)  # no transaction is open meanwhile
    shown = c.compiler.run({"op": "readings", "candidates": got.candidates})
    readings = shown.get("readings") if isinstance(shown, dict) else None
    if not isinstance(readings, list) or not readings:
        raise ApiError("ai_unavailable", "The AI gave no reading that SCRIBE can use. Your words are kept as given.", reason="no_valid_candidates")
    texts = [t for r in readings for t in (r["label"], r["latex"], r["plain"])]
    with api.compiler_db.user_session(who.user_id) as s:
        def work(*_: Any) -> None:
            w = compiled.Writer(s, who.user_id, it, c.compiler.engine)
            w.lock()
            # a reading that is word for word what the student said is the student's, so it is not watched for
            s.execute(text("""insert into scribe.readings (id, user_id, document_id, object_key, words, candidates, shown, texts, model) values (:i, :u, :d, :k, :w,
                cast(:c as jsonb), cast(:s as jsonb), array(select distinct scribe.plain_words(x) from unnest(cast(:t as text[])) x where char_length(scribe.plain_words(x)) >= 4
                and not exists (select 1 from scribe.document_words dw where dw.user_id = :u and dw.document_id = :d and position(scribe.plain_words(x) in scribe.plain_words(dw.text)) > 0)),
                :m)"""), {"i": uuid4(), "u": who.user_id, "d": it.doc, "k": o["air"]["key"], "w": words, "c": compiled.js(got.candidates), "s": compiled.js(readings),
                          "t": texts, "m": (got.model or "")[:80] or None})
            s.execute(text("update scribe.documents set words_read = words_read where user_id = :u and id = :d"), {"u": who.user_id, "d": it.doc})
        new, _, _ = Documents(s, who.user_id).once(key, request, it.doc, work)
    return _show(api, who, at, None, 201 if new else 200)
