"""The endpoints of oral defence and the knowledge graph. What they do is in practice.py; backend/README.md is the contract.

Practice only. Besides the refusal of exam credentials, nothing is asked, answered, kept or shown while a sitting of /v1 is open on this
service (it has no account to tell whose it is), and none of it works for an account that sits an exam of /api/v1 (Database.user_session).
Deleting, and turning the graph off, is always possible but in one's own exam.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import Field

from ..trust.api import Json, dumps_ascii, service
from ..trust.service import Auth, Service
from . import accounts, compiled, practice
from .compile_routes import _c
from .document_routes import Based, Id, Key, _Body, _base, _query, mine
from .documents import path_id
from .errors import ApiError
from .payloads import exact_text, invalid, one_line
from .practice import DEFENCE_SUBJECTS, LABEL, Defence, Graph
from .routes import Body, Language, The, Who, _Patch, no_exam_credentials, rate, read

router = APIRouter(prefix="/api/v1", dependencies=[Depends(no_exam_credentials), Depends(rate)])


def no_sitting(svc: Annotated[Service, Depends(service)]) -> None:
    svc.require_no_exam(None, Auth([], [], []))


PRACTICE = [Depends(no_sitting)]


# --- oral defence ---------------------------------------------------------------------------------------------------------

class NewAnswer(_Body):
    question: Annotated[str, Field(min_length=1, max_length=100)]
    text: exact_text(5000, 1)  # type: ignore[valid-type]
    language: Language


def _session(api: Any, who: Any, sid: UUID, status: int = 200) -> Json:
    with mine(api, who) as d:
        return Json(Defence(d.s, who.user_id).show(sid), status)


@router.get("/defence")
def defence_status(api: The, who: Who) -> Json:
    problem = api.compiler_problem()
    return Json({"available": problem is None, "reason": problem, "experimental": True, "label": LABEL, "subjects": list(DEFENCE_SUBJECTS), "languages": ["en"],
                 "limits": {"answer_characters": 5000}})


@router.post("/documents/{doc}/defence", dependencies=PRACTICE)
def start_defence(doc: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, at, request = read(Based, data), _c(api, who), path_id(doc), ["defence", doc, data]
    with mine(api, who) as d:
        if c.seen_before(key, request):
            return Json(Defence(d.s, who.user_id).show(d.once(key, request, None, lambda *_: None)[1]))
        it = compiled.current(compiled.look(d.s, who.user_id, at), p.base_version)
    asked, left = practice.questions(api.compiler, it)
    with api.compiler_db.user_session(who.user_id) as s:
        d = Defence(s, who.user_id)
        new, sid, _ = d.once(key, request, None, lambda i, _: d.start(i, it, api.compiler.engine, asked, left))
    return _session(api, who, sid, 201 if new else 200)


@router.get("/documents/{doc}/defence", dependencies=PRACTICE)
def defences(doc: str, api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json({"items": Defence(d.s, who.user_id).of_document(path_id(doc))})


@router.get("/defence/{session}", dependencies=PRACTICE)
def get_defence(session: str, api: The, who: Who) -> Json:
    return _session(api, who, path_id(session))


@router.post("/defence/{session}/answers", dependencies=PRACTICE)
def answer_defence(session: str, api: The, who: Who, data: Body, key: Key) -> Json:
    p, c, sid, request = read(NewAnswer, data), _c(api, who), path_id(session), ["defence-answer", session, data]
    with mine(api, who) as d:
        question = Defence(d.s, who.user_id).question(sid, p.question)
        done = c.seen_before(key, request)
    new = False
    if not done:
        found = practice.feedback(api.compiler, question, p.text, p.language)
        with api.compiler_db.user_session(who.user_id) as s:
            d = Defence(s, who.user_id)
            new, _, _ = d.once(key, request, None, lambda i, _: d.answer(i, sid, p.question, p.text, p.language, found, api.compiler.engine))
    return _session(api, who, sid, 201 if new else 200)


@router.delete("/defence/{session}")
def delete_defence(session: str, request: Request, api: The, who: Who) -> Json:
    _query(request)
    with mine(api, who) as d:
        Defence(d.s, who.user_id).remove(path_id(session))
        return Json({"deleted": session})


# --- the knowledge graph ------------------------------------------------------------------------------------------------------

Label = Annotated[str, one_line(120)]
Note = exact_text(2000)
Subject = Literal["mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography"]


class ConsentIn(_Body):
    granted: bool
    notice_version: Annotated[str, Field(min_length=1, max_length=40)] | None = None
    delete: bool | None = None  # when it is turned off: whether what is there is deleted. The student is asked each time


class NewNode(_Body):
    label: Label
    subject: Subject | None = None
    note: Note = ""  # type: ignore[valid-type]


class ChangeNode(_Patch):
    label: Label = ""
    subject: Subject | None = None
    note: Note = ""  # type: ignore[valid-type]


class Merge(Based):
    other: Id
    other_version: Annotated[int, Field(ge=1, le=2**31 - 1)]


class NewEdge(_Body):
    from_node: Id
    to_node: Id
    kind: Literal["related", "prerequisite", "same_as"]
    note: exact_text(300) = ""  # type: ignore[valid-type]
    document_id: Id | None = None
    object_id: Id | None = None


class Keep(_Body):
    node_id: Id | None = None
    label: Label | None = None
    subject: Subject | None = None
    document_id: Id
    object_id: Id | None = None
    session_id: Id | None = None
    answer_id: Id | None = None


def _g(d: Any, who: Any) -> Graph:
    return Graph(d.s, who.user_id)


def _id(v: str | None) -> UUID | None:
    return UUID(v) if v else None


@router.get("/me/knowledge", dependencies=PRACTICE)
def knowledge(api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json(_g(d, who).view())


@router.get("/me/knowledge/consent")
def get_consent(api: The, who: Who) -> Json:
    with mine(api, who) as d:
        return Json(_g(d, who).consent())


@router.post("/me/knowledge/consent")
def set_consent(api: The, who: Who, data: Body, svc: Annotated[Service, Depends(service)]) -> Json:
    p = read(ConsentIn, data)
    if p.granted:
        no_sitting(svc)
        if p.delete is not None:
            raise invalid(("body", "delete"), "only when it is turned off")
        if p.notice_version != practice.NOTICE["version"]:
            raise ApiError("stale_notice", "The notice was changed. Show the new one, and ask again.", notice=practice.NOTICE)
    elif p.delete is None or p.notice_version is not None:
        raise invalid(("body", "delete"), "true or false when it is turned off, and no notice_version")
    with mine(api, who) as d:
        g = _g(d, who)
        g.decide(p.granted, practice.NOTICE["version"])
        deleted = g.clear() if p.delete else None
        return Json({**g.consent(), "deleted": deleted})


@router.post("/me/knowledge/nodes", dependencies=PRACTICE)
def add_node(api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(NewNode, data)
    with mine(api, who) as d:
        g = _g(d, who)
        new, i, _ = g.once(key, ["node", data], None, lambda n, _: g.add_node(n, p.label, p.subject, p.note))
        return Json({**g.view(), "id": str(i)}, 201 if new else 200)


@router.patch("/me/knowledge/nodes/{node}", dependencies=PRACTICE)
def change_node(node: str, api: The, who: Who, data: Body) -> Json:
    p = read(ChangeNode, data)
    with mine(api, who) as d:
        g = _g(d, who)
        g.change_node(path_id(node), p.base_version, p.changes())
        return Json(g.view())


@router.delete("/me/knowledge/nodes/{node}")
def delete_node(node: str, request: Request, api: The, who: Who) -> Json:
    base = _base(request)
    with mine(api, who) as d:
        _g(d, who).remove_node(path_id(node), base)
        return Json({"deleted": node})


@router.post("/me/knowledge/nodes/{node}/merge", dependencies=PRACTICE)
def merge_nodes(node: str, api: The, who: Who, data: Body) -> Json:
    if isinstance(data, dict) and type(v := data.get("other_version")) is float and v == v and abs(v) < 2**31 and v == int(v):
        data = {**data, "other_version": int(v)}  # JSON numbers arrive as floats
    p = read(Merge, data)
    if p.other == node:
        raise invalid(("body", "other"), "another concept")
    with mine(api, who) as d:
        g = _g(d, who)
        g.merge(path_id(node), p.base_version, UUID(p.other), p.other_version)
        return Json(g.view())


@router.post("/me/knowledge/edges", dependencies=PRACTICE)
def add_edge(api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(NewEdge, data)
    if p.from_node == p.to_node:
        raise invalid(("body", "to_node"), "another concept")
    if p.object_id and not p.document_id:
        raise invalid(("body", "document_id"), "the document of the object")
    with mine(api, who) as d:
        g = _g(d, who)
        new, i, _ = g.once(key, ["edge", data], None, lambda e, _: g.add_edge(e, UUID(p.from_node), UUID(p.to_node), p.kind, p.note, _id(p.document_id), _id(p.object_id)))
        return Json({**g.view(), "id": str(i)}, 201 if new else 200)


@router.delete("/me/knowledge/edges/{edge}")
def delete_edge(edge: str, request: Request, api: The, who: Who) -> Json:
    _query(request)
    with mine(api, who) as d:
        _g(d, who).remove("graph_edges", path_id(edge))
        return Json({"deleted": edge})


@router.post("/me/knowledge/evidence", dependencies=PRACTICE)
def keep(api: The, who: Who, data: Body, key: Key) -> Json:
    p = read(Keep, data)
    if (p.node_id is None) == (p.label is None):
        raise invalid(("body",), "either node_id or label")
    if (p.session_id is None) != (p.answer_id is None) or (p.answer_id and p.object_id):
        raise invalid(("body",), "an object_id, or a session_id and an answer_id, or neither")
    with mine(api, who) as d:
        g = _g(d, who)
        new, i, _ = g.once(key, ["evidence", data], None, lambda e, _: g.keep(e, _id(p.node_id), p.label, p.subject, UUID(p.document_id), _id(p.object_id),
                                                                               _id(p.session_id), _id(p.answer_id)))
        return Json({**g.view(), "id": str(i)}, 201 if new else 200)


@router.delete("/me/knowledge/evidence/{evidence}")
def delete_evidence(evidence: str, request: Request, api: The, who: Who) -> Json:
    _query(request)
    with mine(api, who) as d:
        _g(d, who).remove("graph_evidence", path_id(evidence))
        return Json({"deleted": evidence})


@router.get("/me/knowledge/export")
def export_knowledge(api: The, who: Who) -> Response:
    with mine(api, who) as d:
        out = _g(d, who).view(whole=True)
    return Response(dumps_ascii(out).encode("ascii"), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="scribe-knowledge-graph.json"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


@router.delete("/me/knowledge")
def delete_knowledge(request: Request, api: The, who: Who) -> Json:
    _query(request)
    with mine(api, who) as d:
        return Json({"deleted": _g(d, who).clear()})
