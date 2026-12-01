"""The document endpoints of /api/v1: strict bodies and queries. What they do is in documents.py.

Documents are practice work. An exam credential is refused here as everywhere in /api/v1, and no exam answer can be stored
(documents.mode). While the user sits an exam everything here is refused (Database.user_session, and migration 0005 in the database).
"""
from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field

from ..trust.api import Json, idempotency_key
from . import accounts
from .documents import Documents, not_found, path_id
from .payloads import Kind, _whole, exact_text, invalid, one_line, read_payload
from .routes import Body, Language, The, Who, _Patch, no_exam_credentials, rate, read

router = APIRouter(prefix="/api/v1/documents", dependencies=[Depends(no_exam_credentials), Depends(rate)])

Subject = Literal["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"]
Title = Annotated[str, one_line(200)]
Words = exact_text(20000, 1)  # as received: nothing is trimmed, and nothing that would have to be changed is taken
Key = Annotated[str, Depends(idempotency_key)]


def _uuid(v: str) -> str:
    try:
        if str(UUID(v)) == v:
            return v
    except ValueError:
        pass
    raise ValueError("not an id")


Id = Annotated[str, Field(max_length=36), AfterValidator(_uuid)]


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Based(_Body):
    base_version: Annotated[int, BeforeValidator(_whole), Field(ge=1, le=2**31 - 1)]


class New(_Body):
    title: Title
    subject: Subject
    language: Language = "en"
    words: Words | None = None  # type: ignore[valid-type]
    words_language: Language | None = None


class Change(_Patch):  # the defaults are never used: only the fields that were sent are written
    title: Title = ""
    subject: Subject = "physics"
    language: Language = "en"
    status: Literal["draft", "ready", "needs-review"] = "draft"
    favourite: bool = False


class Duplicate(Based):
    title: Title | None = None


class NewWords(Based):
    text: Words  # type: ignore[valid-type]
    language: Language
    kind: Literal["dictation", "command"] = "dictation"


SpokenNames = Annotated[list[Annotated[str, one_line(100)]], Field(max_length=10)]
Description = exact_text(2000)


class NewObject(Based):
    kind: Kind
    payload: dict[str, Any]
    title: Annotated[str, one_line(200, 0)] = ""
    description: Description = ""  # type: ignore[valid-type]
    spoken_names: SpokenNames = []
    after: Id | None = None  # an object's id; null is the first place; not sent is the last


class ChangeObject(_Patch):
    payload: dict[str, Any] = {}
    title: Annotated[str, one_line(200, 0)] = ""
    description: Description = ""  # type: ignore[valid-type]
    spoken_names: SpokenNames = []


class Order(Based):
    ids: Annotated[list[Id], Field(max_length=200)]


# --- queries -------------------------------------------------------------------------------------------
def _query(request: Request, *allowed: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for k, v in request.query_params.multi_items():
        if k not in allowed:
            raise invalid(("query",), "an unknown parameter")
        if k in out:
            raise invalid(("query", k), "given twice")
        out[k] = v
    return out


def _count(q: dict[str, str], name: str, default: int | None, most: int) -> int | None:
    if name not in q:
        return default
    if not re.fullmatch(r"[1-9][0-9]{0,9}", q[name], re.ASCII) or int(q[name]) > most:
        raise invalid(("query", name), f"a whole number from 1 to {most}")
    return int(q[name])


def _base(request: Request) -> int:
    base = _count(_query(request, "base_version"), "base_version", None, 2**31 - 1)
    if base is None:
        raise invalid(("query", "base_version"), "required")
    return base


def _list_query(request: Request) -> dict[str, Any]:
    q = _query(request, "limit", "cursor", "sort", "subject", "favourite", "bin", "updated_from", "updated_to", "q")
    out: dict[str, Any] = {"limit": _count(q, "limit", 20, 100), "sort": q.get("sort", "created"), "bin": False}
    if "cursor" in q:
        if not 1 <= len(q["cursor"]) <= 300:
            raise invalid(("query", "cursor"), "not a cursor")
        out["cursor"] = q["cursor"]
    for k, options in (("sort", ("created", "updated")), ("subject", Subject.__args__)):
        if k in q:
            if q[k] not in options:
                raise invalid(("query", k), "one of " + ", ".join(options))
            out[k] = q[k]
    for k in ("favourite", "bin"):
        if k in q:
            if q[k] not in ("true", "false"):
                raise invalid(("query", k), "true or false")
            out[k] = q[k] == "true"
    for k in ("updated_from", "updated_to"):
        if k in q:
            try:
                if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)", q[k], re.ASCII) or q[k] < "1900":
                    raise ValueError
                out[k] = datetime.fromisoformat(q[k])
            except ValueError:
                raise invalid(("query", k), "a date and time with its offset, such as 2026-11-30T00:00:00Z") from None
    if "q" in q:
        if not 1 <= len(q["q"]) <= 100 or "\x00" in q["q"] or any("\ud800" <= c <= "\udfff" for c in q["q"]):
            raise invalid(("query", "q"), "1 to 100 characters")
        out["q"] = q["q"]
    return out


def _number(v: str) -> int:
    if not re.fullmatch(r"[1-9][0-9]{0,8}", v, re.ASCII):
        raise not_found()
    return int(v)


# --- endpoints -------------------------------------------------------------------------------------------
@contextmanager
def mine(api: Any, who: Any) -> Iterator[Documents]:
    with api.db.user_session(who.user_id) as s:
        accounts.get_user(s, who)  # made on the first call; a closed account is refused
        yield Documents(s, who.user_id)


def _created(d: Documents, done: tuple[bool, UUID, UUID | None], with_object: bool = False) -> Json:
    new, doc, obj = done
    return Json({**d.get(doc), **({"object_id": str(obj)} if with_object else {})}, 201 if new else 200)


@router.get("")
def list_documents(request: Request, api: The, who: Who) -> Json:
    q = _list_query(request)
    with mine(api, who) as d:
        return Json(d.list(q))


@router.post("")
def create(api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(New, data)
    if p.words_language and p.words is None:
        raise invalid(("body", "words_language"), "there are no words")
    with mine(api, who) as d:
        return _created(d, d.once(key, ["create", data], None, lambda doc, _: d.create(doc, p.title, p.subject, p.language, p.words, p.words_language)))


@router.get("/{doc}")
def get(doc: str, api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json(d.get(path_id(doc)))


@router.patch("/{doc}")
def change(doc: str, api: The, who: Who, data: Body) -> Json:
    p = read(Change, data)
    with mine(api, who) as d:
        d.change(path_id(doc), p.base_version, p.changes())
        return Json(d.summary(path_id(doc)))


@router.post("/{doc}/duplicate")
def duplicate(doc: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, source = read(Duplicate, data), path_id(doc)
    with mine(api, who) as d:
        return _created(d, d.once(key, ["duplicate", doc, data], None, lambda new, _: d.duplicate(source, p.base_version, new, p.title)))


@router.post("/{doc}/bin")
def to_bin(doc: str, api: The, who: Who, data: Body) -> Json:
    p = read(Based, data)
    with mine(api, who) as d:
        d.bin(path_id(doc), p.base_version)
        return Json(d.summary(path_id(doc)))


@router.post("/{doc}/restore")
def from_bin(doc: str, api: The, who: Who, data: Body) -> Json:
    p = read(Based, data)
    with mine(api, who) as d:
        d.unbin(path_id(doc), p.base_version)
        return Json(d.summary(path_id(doc)))


@router.delete("/{doc}")
def delete(doc: str, request: Request, api: The, who: Who) -> Json:
    base = _base(request)
    with mine(api, who) as d:
        d.delete(path_id(doc), base)
        return Json({"deleted": doc})


@router.post("/{doc}/words")
def add_words(doc: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, at = read(NewWords, data), path_id(doc)
    with mine(api, who) as d:
        return _created(d, d.once(key, ["words", doc, data], at, lambda *_: d.add_words(at, p.base_version, p.text, p.language, p.kind)))


@router.post("/{doc}/objects")
def add_object(doc: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, at = read(NewObject, data), path_id(doc)
    payload = read_payload(p.kind, p.payload)
    with mine(api, who) as d:
        return _created(d, d.once(key, ["object", doc, data], at, lambda _, obj: d.add_object(
            at, obj, p.base_version, p.kind, payload, p.title, p.description, p.spoken_names, p.after and UUID(p.after),
            "after" not in p.model_fields_set)), with_object=True)


@router.post("/{doc}/objects/order")
def reorder(doc: str, api: The, who: Who, data: Body) -> Json:
    p = read(Order, data)
    with mine(api, who) as d:
        d.reorder(path_id(doc), p.base_version, [UUID(x) for x in p.ids])
        return Json(d.get(path_id(doc)))


@router.patch("/{doc}/objects/{obj}")
def change_object(doc: str, obj: str, api: The, who: Who, data: Body) -> Json:
    p = read(ChangeObject, data)
    with mine(api, who) as d:
        d.change_object(path_id(doc), path_id(obj), p.base_version, p.changes())
        return Json(d.get(path_id(doc)))


@router.delete("/{doc}/objects/{obj}")
def remove_object(doc: str, obj: str, request: Request, api: The, who: Who) -> Json:
    base = _base(request)
    with mine(api, who) as d:
        d.remove_object(path_id(doc), path_id(obj), base)
        return Json(d.get(path_id(doc)))


@router.post("/{doc}/undo")
def undo(doc: str, api: The, who: Who, data: Body) -> Json:
    return _undo(doc, api, who, data, False)


@router.post("/{doc}/redo")
def redo(doc: str, api: The, who: Who, data: Body) -> Json:
    return _undo(doc, api, who, data, True)


def _undo(doc: str, api: Any, who: Any, data: Any, forward: bool) -> Json:
    p = read(Based, data)
    with mine(api, who) as d:
        d.undo(path_id(doc), p.base_version, forward)
        return Json(d.get(path_id(doc)))


@router.get("/{doc}/versions")
def versions(doc: str, request: Request, api: The, who: Who) -> Json:
    q = _query(request, "limit", "before")
    limit, before = _count(q, "limit", 20, 100), _count(q, "before", None, 2**31 - 1)
    with mine(api, who) as d:
        return Json(d.versions(path_id(doc), limit or 20, before))


@router.get("/{doc}/versions/{number}")
def version(doc: str, number: str, api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json(d.version(path_id(doc), _number(number)))


@router.post("/{doc}/versions/{number}/restore")
def restore(doc: str, number: str, api: The, who: Who, data: Body) -> Json:
    p = read(Based, data)
    with mine(api, who) as d:
        d.restore(path_id(doc), p.base_version, _number(number))
        return Json(d.get(path_id(doc)))
