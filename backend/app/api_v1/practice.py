"""Oral defence and the knowledge graph, as data. The endpoints are in practice_routes.py.

Oral defence (Experimental): the compiler worker says which questions a document raises and which points of a rule an answer has; here that
is checked as data and written as scribe_compiler. Nothing counts, sums up or judges: there is no score, no pass or fail, no verdict.

The knowledge graph holds what the student put there, and only while their last word was yes. The database enforces that (migration 0004);
the checks here only give the refusal a name.
"""
from __future__ import annotations

from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import text

from .compiled import Seen, compilation, given, js
from .compiler import Compiler, unavailable
from .documents import Documents, _time, not_found
from .errors import ApiError

# --- oral defence -----------------------------------------------------------------------------------------------------------

DEFENCE_SUBJECTS = ("mathematics", "physics", "computer-science", "music")  # the ones with rules (backend/compiler/defence.ts)
LABEL = "Experimental and rule-based: patterns of English words are compared with your answer. It is not a grade, and a point it does not find may still be there."


class _Out(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


S = Annotated[str, Field(min_length=1, max_length=300)]


class _Point(_Out):
    id: Annotated[str, Field(max_length=20)]
    name: S


class _Question(_Out):
    key: Annotated[str, Field(max_length=100)]
    concept: Annotated[str, Field(min_length=1, max_length=120)]
    level: Literal["recall", "explain"]
    text: S
    about: S
    name: Annotated[str, Field(max_length=300)]
    points: Annotated[list[_Point], Field(min_length=1, max_length=10)]


class _Left(_Out):
    question: Annotated[str, Field(max_length=100)]
    why: S


class _Questions(_Out):
    questions: Annotated[list[_Question], Field(max_length=50)]
    left_out: Annotated[list[_Left], Field(max_length=50)]


class _Found(_Out):
    id: str
    name: str
    present: bool | None
    quotes: Annotated[list[Annotated[str, Field(min_length=1, max_length=5000)]], Field(max_length=10)]
    hint: Annotated[str, Field(max_length=300)] | None


class _Feedback(_Out):
    read: bool
    points: list[_Found]


def refuse(reason: str, detail: str, **extra: Any) -> ApiError:
    return ApiError("defence_refused", detail, reason=reason, **extra)


def questions(compiler: Compiler, it: Seen) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """What this document raises, or a refusal in words. Never a question that does not come from it."""
    if it.subject not in DEFENCE_SUBJECTS:
        raise refuse("no_rules", "SCRIBE has no rules for an oral defence in this subject, so it asks nothing. A question without rules behind it would only look like one.",
                     subjects=list(DEFENCE_SUBJECTS))
    state = compilation(it, compiler.engine)
    if not state["compiled"] or not state["current"]:
        raise refuse("compile_first", "Compile or check the document first: the questions come from what is in it now.")
    try:
        got = _Questions.model_validate(compiler.run({"op": "defence", "input": given(it, it.use(all_new=False))}))
    except ValidationError:
        raise unavailable("bad_output") from None
    asked, left = [], [x.model_dump() for x in got.left_out]
    for q in got.questions:
        o = it.by_key.get(q.about)  # an object changed by hand has no key any more: the question would be about what is not there
        if o is None or o["validation_state"] in ("inconsistent", "needs-review"):
            left.append({"question": q.key, "why": "What this question is about was changed by hand, or needs review first."})
        else:
            asked.append({**q.model_dump(exclude={"about", "name"}), "object_id": o["id"], "number": len(asked) + 1,
                          "why": f"This comes from {q.name or 'an object'} of your document."})
    if not asked:
        raise refuse("no_questions", "Nothing in this document is something SCRIBE has a question for. It asks no general ones.", left_out=left)
    return asked, left


def feedback(compiler: Compiler, question: dict[str, Any], answer: str, language: str) -> dict[str, Any]:
    raw = compiler.run({"op": "assess", "question": question["key"], "answer": answer, "language": language})
    try:
        f = _Feedback.model_validate(raw)
        if [(p.id, p.name) for p in f.points] != [(p["id"], p["name"]) for p in question["points"]]:
            raise ValueError
        for p in f.points:  # it quotes the student, word for word, or it says nothing
            if any(q not in answer for q in p.quotes) or p.present is not (bool(p.quotes) if f.read else None):
                raise ValueError
    except (ValidationError, ValueError):
        raise unavailable("bad_output") from None
    return f.model_dump()


class Defence(Documents):
    """The sessions of one user, in one transaction."""

    def start(self, sid: UUID, it: Seen, engine: str, asked: list[dict[str, Any]], left: list[dict[str, Any]]) -> None:
        self._lock(it.doc, it.version)
        self._do("insert into scribe.defence_sessions (id, user_id, document_id, document_version, subject, engine, questions, left_out) "
                 "values (:i, :u, :d, :v, :s, :e, cast(:q as jsonb), cast(:l as jsonb))", i=sid, d=it.doc, v=it.version, s=it.subject, e=engine, q=js(asked), l=js(left))

    def row(self, sid: UUID) -> dict[str, Any]:
        r = self._one("select s.*, d.title from scribe.defence_sessions s join scribe.documents d on d.user_id = s.user_id and d.id = s.document_id "
                      "where s.user_id = :u and s.id = :i", i=sid)
        if r is None:
            raise not_found()
        return dict(r)

    def question(self, sid: UUID, key: str) -> dict[str, Any]:
        q = next((x for x in self.row(sid)["questions"] if x["key"] == key), None)
        if q is None:
            raise not_found()
        return q

    def answer(self, aid: UUID, sid: UUID, question: str, said: str, language: str, found: dict[str, Any], engine: str) -> None:
        self._do("insert into scribe.defence_answers (id, user_id, session_id, question, text, language, feedback, engine) "
                 "values (:i, :u, :s, :q, :t, :l, cast(:f as jsonb), :e)", i=aid, s=sid, q=question, t=said, l=language, f=js(found), e=engine)

    def show(self, sid: UUID) -> dict[str, Any]:
        r = self.row(sid)
        answers = self._all("select id, question, text, language, feedback, created_at from scribe.defence_answers where user_id = :u and session_id = :i order by created_at, id", i=sid)
        return {**self._head(r), "left_out": r["left_out"], "label": LABEL,
                # what is expected is not shown before there is an answer to it
                "questions": [{k: q[k] for k in ("number", "key", "concept", "level", "text", "why", "object_id")} for q in r["questions"]],
                "answers": [{"id": str(a["id"]), "question": a["question"], "text": a["text"], "language": a["language"], "created_at": _time(a["created_at"]), "feedback": a["feedback"]}
                            for a in answers]}

    @staticmethod
    def _head(r: Any) -> dict[str, Any]:
        return {"id": str(r["id"]), "document_id": str(r["document_id"]), "document_version": r["document_version"], "document_title": r["title"], "subject": r["subject"],
                "experimental": True, "created_at": _time(r["created_at"])}

    def of_document(self, doc: UUID) -> list[dict[str, Any]]:
        self.summary(doc)
        rows = self._all("select s.*, d.title, jsonb_array_length(s.questions) as asked, (select count(distinct a.question) from scribe.defence_answers a where a.user_id = :u and "
                         "a.session_id = s.id) as answered from scribe.defence_sessions s join scribe.documents d on d.user_id = s.user_id and d.id = s.document_id "
                         "where s.user_id = :u and s.document_id = :d order by s.created_at desc, s.id", d=doc)
        return [{**self._head(r), "question_count": r["asked"], "answered_count": r["answered"]} for r in rows]

    def remove(self, sid: UUID) -> None:
        if not self._do("delete from scribe.defence_sessions where user_id = :u and id = :i", i=sid):
            raise not_found()


# --- the knowledge graph ------------------------------------------------------------------------------------------------------

NOTICE = {
    "version": "2026-12-01",
    "text": ("The knowledge graph keeps the concepts and connections that you add, and the evidence that you choose to keep: a document, an object, or an answer of an oral defence, "
             "with its source and the time. Nothing is kept unless you ask for that one thing. It is stored on this server under your account, it is never used in an exam, for "
             "advertising or to grade you, and nobody else is shown it. You can change, export or delete any of it. Turning it off stops everything at once, and you choose then "
             "whether what is there is deleted."),
}
MEANING = {
    "encountered": "You kept something of yours in which it occurs.",
    "explained": "You kept an answer of yours in which the rules found a point. They are patterns of words: it says nothing of how good the answer is.",
    "demonstrated": "You kept an object of yours that a check says is Verified, and something else from another document or session. It is not a grade, and not mastery.",
}
WORDS_SHOWN = 300


def state_of(evidence: list[dict[str, Any]]) -> str | None:
    """By what was kept, and nothing else. No evidence, no state."""
    kinds = {e["kind"] for e in evidence}
    if not kinds:
        return None
    if "demonstrated" in kinds and len({e["session_id"] or e["document_id"] for e in evidence}) >= 2:
        return "demonstrated"
    return "explained" if "explained" in kinds else "encountered"


class Graph(Documents):
    """The knowledge graph of one user, in one transaction."""

    def consent(self) -> dict[str, Any]:
        r = self._one("select granted, notice, created_at from scribe.consents where user_id = :u and what = 'knowledge_graph' order by number desc limit 1")
        return {"granted": bool(r and r["granted"]), "notice_version": r and r["notice"], "at": r and _time(r["created_at"]), "notice": NOTICE}

    def decide(self, granted: bool, notice: str) -> None:
        if self.consent()["granted"] is not granted or granted:
            self._do("insert into scribe.consents (user_id, what, granted, notice) values (:u, 'knowledge_graph', :g, :n)", g=granted, n=notice)

    def need(self) -> None:
        if not self.consent()["granted"]:
            raise ApiError("consent_needed", "The knowledge graph is off. Nothing is kept in it until you turn it on.", notice_version=NOTICE["version"])

    # --- reading
    def view(self, whole: bool = False) -> dict[str, Any]:
        nodes = self._all("select * from scribe.graph_nodes where user_id = :u order by created_at, id")
        edges = self._all("select * from scribe.graph_edges where user_id = :u order by created_at, id")
        rows = [self._evidence(e, whole) for e in self._all("select e.*, d.title as document from scribe.graph_evidence e join scribe.documents d on d.user_id = e.user_id and "
                                                            "d.id = e.document_id where e.user_id = :u order by e.created_at, e.id")]
        of: dict[str, list[dict[str, Any]]] = {}
        for e in rows:
            of.setdefault(e["node_id"], []).append(e)
        out = []
        for n in nodes:
            mine = of.get(str(n["id"]), [])
            out.append({"id": str(n["id"]), "label": n["label"], "subject": n["subject"], "note": n["note"], "version": n["version"], "added_at": _time(n["created_at"]),
                        "updated_at": _time(n["updated_at"]), "state": state_of(mine), "counts": {k: sum(e["kind"] == k for e in mine) for k in MEANING}, "evidence": mine})
        return {"consent": self.consent(), "meaning": MEANING, "nodes": out,
                "edges": [{"id": str(e["id"]), "from": str(e["from_node"]), "to": str(e["to_node"]), "kind": e["kind"], "note": e["note"], "added_at": _time(e["created_at"]),
                           "document_id": e["document_id"] and str(e["document_id"]), "object_id": e["object_id"] and str(e["object_id"])} for e in edges]}

    @staticmethod
    def _evidence(e: Any, whole: bool) -> dict[str, Any]:
        words = e["words"] if whole else e["words"][:WORDS_SHOWN]
        return {"id": str(e["id"]), "node_id": str(e["node_id"]), "kind": e["kind"], "title": e["title"], "words": words, "words_cut": len(words) < len(e["words"]), "verdict": e["verdict"],
                "document_id": str(e["document_id"]), "document_title": e["document"], "object_id": e["object_id"] and str(e["object_id"]),
                "session_id": e["session_id"] and str(e["session_id"]), "answer_id": e["answer_id"] and str(e["answer_id"]), "kept_at": _time(e["created_at"])}

    # --- nodes
    def add_node(self, node: UUID, label: str, subject: str | None, note: str) -> None:
        self.need()
        if self._labelled(label):
            raise ApiError("limit_reached", "There is a concept of this name already.", limit="graph_labels", max=1)
        self._do("insert into scribe.graph_nodes (id, user_id, label, subject, note) values (:i, :u, :l, :s, :n)", i=node, l=label, s=subject, n=note)

    def _labelled(self, label: str) -> UUID | None:
        r = self._one("select id from scribe.graph_nodes where user_id = :u and lower(label) = lower(:l) order by created_at, id limit 1", l=label)
        return r and r["id"]

    def _node(self, node: UUID, base: int) -> None:
        r = self._one("select version from scribe.graph_nodes where user_id = :u and id = :i for update", i=node)
        if r is None:
            raise not_found()
        if r["version"] != base:
            raise ApiError("stale_base", "This was changed elsewhere. Read it again and repeat the change.", head_version=r["version"])

    def change_node(self, node: UUID, base: int, changes: dict[str, Any]) -> None:
        self._node_for_change(node, base)
        self._do(f"update scribe.graph_nodes set {', '.join(f'{k} = :{k}' for k in changes)} where user_id = :u and id = :i", i=node, **changes)

    def _node_for_change(self, node: UUID, base: int) -> None:
        self._exists("graph_nodes", node)  # the same 404 whether it is on or off
        self.need()
        self._node(node, base)

    def _exists(self, table: str, i: UUID) -> None:
        if self._one(f"select 1 as here from scribe.{table} where user_id = :u and id = :i", i=i) is None:
            raise not_found()

    def remove_node(self, node: UUID, base: int) -> None:
        r = self._one("select version from scribe.graph_nodes where user_id = :u and id = :i", i=node)
        if r is None:
            raise not_found()
        if not self._do("delete from scribe.graph_nodes where user_id = :u and id = :i and version = :b", i=node, b=base):
            raise ApiError("stale_base", "This was changed elsewhere. Read it again and repeat the change.", head_version=r["version"])

    def merge(self, node: UUID, base: int, other: UUID, other_base: int) -> None:
        """`other` becomes part of `node`: its evidence and connections, not its name or note."""
        for i, b in sorted(((node, base), (other, other_base))):
            self._node_for_change(i, b)
        self._do("delete from scribe.graph_edges where user_id = :u and ((from_node = :a and to_node = :b) or (from_node = :b and to_node = :a))", a=node, b=other)
        for end in ("from_node", "to_node"):
            self._do(f"update scribe.graph_edges set {end} = :a where user_id = :u and {end} = :b", a=node, b=other)
        self._do("delete from scribe.graph_edges e using scribe.graph_edges f where e.user_id = :u and f.user_id = :u and (e.from_node, e.to_node, e.kind) = "
                 "(f.from_node, f.to_node, f.kind) and (f.created_at, f.id) < (e.created_at, e.id)")
        self._do("update scribe.graph_evidence set node_id = :a where user_id = :u and node_id = :b", a=node, b=other)
        self._do("delete from scribe.graph_nodes where user_id = :u and id = :b", b=other)
        self._do("update scribe.graph_nodes set label = label where user_id = :u and id = :a", a=node)  # the trigger counts the version

    # --- edges and evidence
    def add_edge(self, edge: UUID, a: UUID, b: UUID, kind: str, note: str, doc: UUID | None, obj: UUID | None) -> None:
        for n in (a, b):
            self._exists("graph_nodes", n)
        self._source(doc, obj)
        self.need()
        if self._one("select 1 as here from scribe.graph_edges where user_id = :u and from_node = :a and to_node = :b and kind = :k", a=a, b=b, k=kind):
            raise ApiError("limit_reached", "This connection is there already.", limit="graph_same_edge", max=1)
        self._do("insert into scribe.graph_edges (id, user_id, from_node, to_node, kind, note, document_id, object_id) values (:i, :u, :a, :b, :k, :n, :d, :o)",
                 i=edge, a=a, b=b, k=kind, n=note, d=doc, o=obj)

    def _source(self, doc: UUID | None, obj: UUID | None) -> None:
        if doc is not None:
            self._exists("documents", doc)
        if obj is not None and self._one("select 1 as here from scribe.objects where user_id = :u and document_id = :d and id = :o", d=doc, o=obj) is None:
            raise not_found()

    def keep(self, i: UUID, node: UUID | None, label: str | None, subject: str | None, doc: UUID, obj: UUID | None, session: UUID | None, answer: UUID | None) -> None:
        """Evidence, at the student's word. A new concept is made with it when its name is new."""
        self._source(doc, obj)
        if answer is not None and self._one("select 1 as here from scribe.defence_answers a join scribe.defence_sessions s on s.user_id = a.user_id and s.id = a.session_id "
                                            "where a.user_id = :u and a.id = :a and s.id = :s and s.document_id = :d", a=answer, s=session, d=doc) is None:
            raise not_found()
        if node is not None:
            self._exists("graph_nodes", node)
        self.need()
        if node is None:
            node = self._labelled(label or "")
            if node is None:
                node = uuid4()
                self._do("insert into scribe.graph_nodes (id, user_id, label, subject) values (:i, :u, :l, :s)", i=node, l=label, s=subject)
        self._do("insert into scribe.graph_evidence (id, user_id, node_id, document_id, object_id, session_id, answer_id) values (:i, :u, :n, :d, :o, :s, :a)",
                 i=i, n=node, d=doc, o=obj, s=session, a=answer)

    def remove(self, table: str, i: UUID) -> None:
        if not self._do(f"delete from scribe.{table} where user_id = :u and id = :i", i=i):
            raise not_found()

    def clear(self) -> dict[str, int]:
        n = {"evidence": self._do("delete from scribe.graph_evidence where user_id = :u"), "edges": self._do("delete from scribe.graph_edges where user_id = :u")}
        return {"nodes": self._do("delete from scribe.graph_nodes where user_id = :u"), **n}
