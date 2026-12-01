"""Documents as the compiler sees them: the words go to the worker, and what it answered is checked and written.

Reading is done as scribe_app. Everything here that writes does so as scribe_compiler, in one transaction: the words of a command or an
answer, the objects, the version of the history, and the last answer. The worker runs in between, with no transaction open, so the
document's version is compared again under its lock: if anything was changed meanwhile, nothing is written (stale_base).
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal
from uuid import UUID, uuid5

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import text
from sqlalchemy.orm import Session

from ..trust.canonical import H
from .compiler import SUBJECTS, Compiler, unavailable
from .documents import Documents, not_found
from .errors import ApiError
from .payloads import SHAPES, Kind

MAX_OBJECT_BYTES, MAX_AIR_BYTES, MAX_CHECKS_BYTES = 110_000, 120_000, 60_000  # the database's own limits are a little wider
SPEECH_LEVELS = ("brief", "detailed", "structural")


def js(x: Any) -> str:
    """JSON that PostgreSQL stores: half a surrogate pair (text that was cut for display) becomes a question mark."""
    return json.dumps(x, ensure_ascii=False, allow_nan=False).encode("utf-8", "replace").decode("utf-8")


def units(s: str, start: int, end: int) -> str:
    """JavaScript's slice: spans count UTF-16 code units."""
    return s.encode("utf-16-le")[2 * start:2 * end].decode("utf-16-le", "replace")


# --- what the worker may answer. Anything else is bad output, and no result --------------------------------

class _Out(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


Short, Long = Annotated[str, Field(max_length=300)], Annotated[str, Field(max_length=4000)]


class _Ref(_Out):
    id: Annotated[int, Field(ge=1, le=100)]
    span: Annotated[list[Annotated[int, Field(ge=0, le=40000)]], Field(min_length=2, max_length=2)]


class _Object(_Out):
    key: Annotated[str, Field(min_length=1, max_length=300)]
    kind: Kind
    title: Annotated[str, Field(max_length=200)]
    description: Annotated[str, Field(max_length=2000)]
    payload: dict[str, Any]
    spoken_names: Annotated[list[Annotated[str, Field(max_length=100)]], Field(max_length=10)]
    source: list[_Ref]
    transform: Literal["T0", "T1", "T2", "T3", "T4"]
    actor: Literal["student", "system", "ai_proposal"]
    state: Literal["consistent", "needs-review", "inconsistent", "not-validated"]
    verdict: Literal["verified", "consistent", "unchecked", "conflict", "invalid"]
    checks: list[dict[str, Any]]
    air: dict[str, Any]


class _Word(_Out):
    seq: int
    read_as: Literal["dictation", "command", "answer"]
    state: Literal["read", "unread", "refused", "set-aside"]
    say: Long
    code: Short | None = None
    confirm: bool = False
    changed: bool = False


class _Result(_Out):
    words: list[_Word]
    objects: list[_Object]
    extra: list[dict[str, Any]]
    questions: list[dict[str, Any]]
    changes: list[dict[str, Any]]
    before: list[str] | None


def _checked(raw: Any, asked: list[dict[str, Any]]) -> _Result:
    try:
        r = _Result.model_validate(raw)
        if [w.seq for w in r.words] != [w["seq"] for w in asked] or len({o.key for o in r.objects}) != len(r.objects):
            raise ValueError
        for o in r.objects:
            if o.verdict not in {"consistent": ("verified", "consistent"), "inconsistent": ("conflict", "invalid"), "not-validated": ("unchecked",)}.get(o.state, (o.verdict,)):
                raise ValueError
            if o.air.get("key") != o.key or not isinstance(o.air.get("depends"), list) or (o.verdict == "verified" and (o.actor == "ai_proposal" or o.transform == "T4")):
                raise ValueError
            for part, most in ((o.payload, MAX_OBJECT_BYTES), (o.air, MAX_AIR_BYTES), (o.checks, MAX_CHECKS_BYTES)):
                if len(js(part).encode()) > most:
                    raise ApiError("limit_reached", "One object would be too large. Nothing was stored; your words are kept.", limit="object_bytes", max=most)
    except (ValidationError, ValueError, TypeError):
        raise unavailable("bad_output") from None
    for o in r.objects:
        try:
            o.payload = SHAPES[o.kind].model_validate(o.payload).model_dump(exclude_none=True)
        except ValidationError as e:
            if any(x["type"] in ("string_too_long", "too_long") for x in e.errors(include_input=False, include_context=False, include_url=False)):
                raise ApiError("limit_reached", "One object would be too long. Nothing was stored; your words are kept.", limit="object_text", max=20000) from None
            raise unavailable("bad_output") from None
    return r


# --- what is there --------------------------------------------------------------------------------------------

@dataclass
class Tail:
    """Words that a command or an answer would add."""
    text: str
    kind: str
    about: str | None = None
    given: str = "words"


@dataclass
class Seen:
    """A document, read in one transaction."""
    doc: UUID
    version: int
    subject: str
    language: str
    lock: bool
    words_read: int
    binned: bool
    state: int | None
    used: list[int]
    words: list[dict[str, Any]]
    objects: list[dict[str, Any]]
    readings: list[dict[str, Any]]
    compilation: dict[str, Any] | None
    by_key: dict[str, dict[str, Any]] = field(default_factory=dict)

    def use(self, all_new: bool) -> set[int]:
        """Dictation always counts. A command or an answer, also one that was typed among the dictation, counts unless it was undone; a new one (not
        read yet) counts when asked for."""
        used, read_as = set(self.used), {w["seq"]: w["read_as"] for w in ((self.compilation or {}).get("result") or {}).get("words", [])}
        return {w["seq"] for w in self.words if (w["seq"] in used or (all_new and (read_as.get(w["seq"], w["kind"]) == "dictation" == w["kind"] or w["seq"] > self.words_read)))}


def look(s: Session, user: UUID, doc: UUID) -> Seen:
    r = s.execute(text("""select d.version, d.subject, d.language, d.semantic_lock, d.words_read, d.deleted_at, h.state, h.words_used,
        (select coalesce(jsonb_agg(jsonb_build_object('seq', w.seq, 'text', w.text, 'language', w.language, 'kind', w.kind, 'about', w.about, 'given', w.given, 'locked', w.locked)
          order by w.seq), '[]') from scribe.document_words w where w.user_id = :u and w.document_id = d.id) as words,
        (select coalesce(jsonb_agg(to_jsonb(o) order by o.position), '[]') from scribe.objects o where o.user_id = :u and o.document_id = d.id) as objects,
        (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at, r.id), '[]') from scribe.readings r where r.user_id = :u and r.document_id = d.id) as readings,
        (select to_jsonb(c) from scribe.compilations c where c.user_id = :u and c.document_id = d.id) as compilation
      from scribe.documents d left join lateral
        (select v.state, v.words_used from scribe.versions v where v.user_id = :u and v.document_id = d.id order by v.number desc limit 1) h on true
      where d.user_id = :u and d.id = :d"""), {"u": user, "d": doc}).mappings().one_or_none()
    if r is None:
        raise not_found()
    return Seen(doc, r["version"], r["subject"], r["language"], r["semantic_lock"], r["words_read"], r["deleted_at"] is not None, r["state"], list(r["words_used"] or []),
                r["words"], r["objects"], r["readings"], r["compilation"], {o["air"]["key"]: o for o in r["objects"] if o["air"]})


def current(it: Seen, base: int) -> Seen:
    if it.version != base:
        raise ApiError("stale_base", "This was changed elsewhere. Read it again and repeat the change.", head_version=it.version)
    if it.binned:
        raise ApiError("in_bin", "This document is in the bin. Restore it first.")
    return it


# --- the worker ---------------------------------------------------------------------------------------------------

def given(it: Seen, use: set[int], tail: list[Tail] = []) -> dict[str, Any]:
    """The words of a document, as the worker is given them."""
    words = [{"seq": w["seq"], "text": w["text"], "kind": w["kind"], "use": w["seq"] in use, "about": w["about"], "locked": w["locked"]} for w in it.words]
    words += [{"seq": len(it.words) + i, "text": t.text, "kind": t.kind, "use": True, "about": t.about, "locked": it.lock} for i, t in enumerate(tail, 1)]
    readings = [{"id": r["id"], "key": r["object_key"], "candidates": r["candidates"], "model": r["model"]} for r in it.readings]
    return {"subject": it.subject, "words": words, "readings": readings, "tail": len(tail)}


def ask(compiler: Compiler, it: Seen, use: set[int], tail: list[Tail] = []) -> _Result:
    data = given(it, use, tail)
    return _checked(compiler.run({"op": "compile", "input": data}), data["words"])


def has_reader(it: Seen) -> bool:
    return it.subject in SUBJECTS


# --- writing, as scribe_compiler ------------------------------------------------------------------------------------

_UPSTREAM = {"checker": "dag.upstream-changed@1", "verdict": "unchecked",
             "detail": "Something this was derived from was changed or removed by hand, so what was checked is no longer there."}


def _demote(o: _Object, there: set[str]) -> None:
    """A verdict is shown only while everything it is about is what was checked."""
    if any(d not in there for d in o.air["depends"]):
        o.verdict, o.state, o.checks = "unchecked", "needs-review", [_UPSTREAM]


@dataclass
class Written:
    changed: list[str]
    rechecked: list[str]
    kept: list[str]
    stale: list[dict[str, str]]


class Writer:
    def __init__(self, s: Session, user: UUID, it: Seen, engine: str):
        self.s, self.user, self.it, self.engine = s, user, it, engine

    def _do(self, sql: str, **kw: Any) -> int:
        return self.s.execute(text(sql), {"u": self.user, "d": self.it.doc, **kw}).rowcount

    def lock(self) -> None:
        r = self.s.execute(text("select version, deleted_at from scribe.documents where user_id = :u and id = :d for no key update"),
                           {"u": self.user, "d": self.it.doc}).mappings().one_or_none()
        if r is None:
            raise not_found()
        if r["version"] != self.it.version:
            raise ApiError("stale_base", "This was changed elsewhere meanwhile, so nothing was written. Read it again and repeat this.", head_version=r["version"])

    def add(self, tail: list[Tail]) -> None:
        for t in tail:
            self._do("insert into scribe.document_words (user_id, document_id, text, language, kind, about, given) values (:u, :d, :t, :l, :k, :a, :g)",
                     t=t.text, l=self.it.language, k=t.kind, a=t.about, g=t.given)

    def objects(self, r: _Result, everything: bool) -> tuple[Written, dict[str, str], bool]:
        """everything: what the words compile to, all of it. Otherwise only what the new words changed: an object that the student removed by
        hand stays removed. An object changed by hand is the student's, and is not touched either way."""
        it, before = self.it, set(r.before or [])
        by_id = {o["id"]: o for o in it.objects}
        ids: dict[str, str] = {}
        kept: list[str] = []
        new: list[_Object] = []
        for o in r.objects:
            ids[o.key] = it.by_key[o.key]["id"] if o.key in it.by_key else str(uuid5(it.doc, o.key))
            if o.key not in it.by_key and ids[o.key] in by_id:
                kept.append(ids[o.key])
            elif everything or o.key in it.by_key or o.key not in before:
                new.append(o)
        there = {o.key for o in new}
        for o in new:
            _demote(o, there)
        wanted = {ids[o.key]: o for o in new}
        # the order the student gave stays; what is new goes after what it follows in the words
        going = {o["id"] for o in it.objects if o["air"] and o["id"] not in wanted and (everything or o["air"]["key"] in before)}
        order = [o["id"] for o in it.objects if o["id"] not in going]
        last: str | None = None
        for o in new:
            i = ids[o.key]
            if i not in order:
                follows = next((order.index(ids[x.key]) for x in new if ids[x.key] in order), len(order))  # the first of the rest, when it goes in front
                order.insert(follows if last is None else order.index(last) + 1, i)
            last = i
        place = {i: n for n, i in enumerate(order, 1)}
        changed, rechecked, gone, fresh = [], [], [], []
        for row in it.objects:
            o = wanted.get(row["id"])
            if not row["air"]:
                continue
            if o is None:
                gone += [row["id"]] if row["id"] in going else []
            elif (row["kind"], row["title"], row["description"], row["payload"]) != (o.kind, o.title, o.description, json.loads(js(o.payload))):
                if row["spoken_names"] != (row["air"].get("names") or row["spoken_names"]):
                    o.spoken_names = row["spoken_names"]  # the student's own names for it
                gone.append(row["id"])
                fresh.append(o)
                changed.append(row["id"])
            elif (row["validation_state"], row["verdict"]) != (o.state, o.verdict):
                rechecked.append(row["id"])
        fresh += [o for o in new if o.key not in it.by_key]
        changed += [ids[o.key] for o in new if o.key not in it.by_key] + [i for i in gone if i not in wanted]
        if gone:
            self._do("delete from scribe.objects where user_id = :u and document_id = :d and id = any(cast(:ids as uuid[])) and air is not null", ids=gone)
        for o in new:
            values = {"o": ids[o.key], "at": place[ids[o.key]], "s": js([s.model_dump() for s in o.source]), "t": o.transform, "a": o.actor, "v": o.state, "w": o.verdict,
                      "c": js(_where(o.checks, ids)), "air": js(o.air)}
            if o in fresh:
                self._do("insert into scribe.objects (id, user_id, document_id, kind, title, description, payload, spoken_names, position, source, transform, actor, validation_state, "
                         "verdict, checks, air) values (:o, :u, :d, :k, :ti, :de, cast(:p as jsonb), cast(:n as text[]), :at, cast(:s as jsonb), :t, :a, :v, :w, cast(:c as jsonb), "
                         "cast(:air as jsonb))", k=o.kind, ti=o.title, de=o.description, p=js(o.payload), n=o.spoken_names, **values)
            else:
                self._do("update scribe.objects set position = :at, source = cast(:s as jsonb), transform = :t, actor = :a, validation_state = :v, verdict = :w, "
                         "checks = cast(:c as jsonb), air = cast(:air as jsonb) where user_id = :u and document_id = :d and id = :o and air is not null", **values)
        hand = [o["id"] for o in it.objects if not o["air"] and o["position"] != place[o["id"]]]
        for i in hand:
            self._do("update scribe.objects set position = :at where user_id = :u and document_id = :d and id = :o", at=place[i], o=i)
        moved = [o["id"] for o in it.objects if o["id"] in place] != [i for i in order if i in by_id]
        return Written(changed, rechecked, kept, _stale(new, ids)), ids, bool(changed or moved)

    def verdicts(self, r: _Result) -> tuple[Written, dict[str, str]]:
        """Only what the checks say now, of objects that are exactly what their words compile to. Nothing of the student's document changes."""
        answered = {o.key: o for o in r.objects}
        there, rechecked, stale = set(), [], []
        for key, row in self.it.by_key.items():
            o = answered.get(key)
            if o and (row["kind"], row["title"], row["description"], row["payload"]) == (o.kind, o.title, o.description, json.loads(js(o.payload))):
                there.add(key)
        ids = {key: row["id"] for key, row in self.it.by_key.items()}
        for key, row in self.it.by_key.items():
            o = answered.get(key)
            if key in there and o:
                _demote(o, there)
                values = (o.state, o.verdict, _where(o.checks, ids))
            else:
                detail = "Your words compile to something else now, so this object was not checked. Compile again to see it."
                values = ("needs-review", "unchecked", [{"checker": "recheck@1", "verdict": "unchecked", "detail": detail}])
                stale.append({"object_id": row["id"], "why": detail})
            if (row["validation_state"], row["verdict"]) != values[:2]:
                rechecked.append(row["id"])
            self._do("update scribe.objects set validation_state = :v, verdict = :w, checks = cast(:c as jsonb) where user_id = :u and document_id = :d and id = :o and air is not null",
                     v=values[0], w=values[1], c=js(values[2]), o=row["id"])
        return Written([], rechecked, [o["id"] for o in self.it.objects if not o["air"]], stale + _stale([o for o in r.objects if o.key in there], ids)), ids

    def version(self, action: str, obj: str | None, used: list[int]) -> None:
        self._do("insert into scribe.versions (user_id, document_id, action, object_id, words_used) values (:u, :d, :a, cast(:o as uuid), cast(:w as integer[]))", a=action, o=obj, w=used)

    def keep(self, r: _Result, w: Written, ids: dict[str, str], words: int, read: int) -> None:
        """The last answer, and one more version of the document."""
        result = {"words": [x.model_dump(exclude_none=True) for x in r.words], "questions": [_ids(q, ids) for q in r.questions], "changes": [_ids(c, ids) for c in r.changes],
                  "extra": r.extra, "kept": w.kept, "stale": w.stale}
        state = self.s.execute(text("select state from scribe.versions where user_id = :u and document_id = :d order by number desc limit 1"),
                               {"u": self.user, "d": self.it.doc}).scalar()
        if len(js(result).encode()) > 1_000_000:
            raise ApiError("limit_reached", "The result is too large. Nothing was stored; your words are kept.", limit="result_bytes", max=1_000_000)
        self._do("insert into scribe.compilations (user_id, document_id, state, words, engine, result) values (:u, :d, :s, :w, :e, cast(:r as jsonb)) "
                 "on conflict (user_id, document_id) do update set state = excluded.state, words = excluded.words, engine = excluded.engine, result = excluded.result",
                 s=state, w=words, e=self.engine, r=js(result))
        self._do("update scribe.documents set words_read = greatest(words_read, :n) where user_id = :u and id = :d", n=read)  # the trigger counts the version


def _where(checks: list[dict[str, Any]], ids: dict[str, str]) -> list[dict[str, Any]]:
    return [{**c, "where": [_ids(w, ids) for w in c["where"]]} if c.get("where") else c for c in checks]


def _ids(x: dict[str, Any], ids: dict[str, str]) -> dict[str, Any]:
    """The compiler's key of an object becomes the object's id, where it has one."""
    out = {k: v for k, v in x.items() if k != "key"}
    if "where" in out:
        out["where"] = [_ids(w, ids) for w in out["where"]]
    return {**out, "object_id": ids.get(x["key"])} if x.get("key") else out


def _stale(objects: list[_Object], ids: dict[str, str]) -> list[dict[str, str]]:
    return [{"object_id": ids[o.key], "why": str(c.get("detail", ""))} for o in objects for c in o.checks
            if str(c.get("checker", "")).startswith("dag.") or str(c.get("detail", "")).startswith("Stale:")]


# --- the operations -----------------------------------------------------------------------------------------------------

class Compiled:
    """One user's documents and the compiler. `app` and `compiler_db` are databases, each with its own role."""

    def __init__(self, app: Any, compiler_db: Any, compiler: Compiler, user: UUID):
        self.app, self.db, self.compiler, self.user = app, compiler_db, compiler, user

    def look(self, doc: UUID) -> Seen:
        with self.app.user_session(self.user) as s:
            return look(s, self.user, doc)

    def seen_before(self, key: str, request: Any) -> bool:
        with self.app.user_session(self.user) as s:
            h = s.execute(text("select request_hash from scribe.idempotency_keys where user_id = :u and key = :k"), {"u": self.user, "k": key}).scalar()
        if h is not None and h != H(request):
            raise ApiError("idempotency_key_reused", "This Idempotency-Key was used for another request.")
        return h is not None

    def compile(self, doc: UUID, base: int) -> Written:
        it = current(self.look(doc), base)
        use = it.use(all_new=True)
        r = ask(self.compiler, it, use)
        with self.db.user_session(self.user) as s:
            w = Writer(s, self.user, it, self.compiler.engine)
            w.lock()
            out, ids, changed = w.objects(r, everything=True)
            if changed or sorted(use) != sorted(it.used):
                w.version("compiled", None, sorted(use))
            w.keep(r, out, ids, len(it.words), len(it.words))
        return out

    def validate(self, doc: UUID, base: int) -> Written:
        it = current(self.look(doc), base)
        r = ask(self.compiler, it, it.use(all_new=False))
        with self.db.user_session(self.user) as s:
            w = Writer(s, self.user, it, self.compiler.engine)
            w.lock()
            out, ids = w.verdicts(r)
            w.keep(r, out, ids, it.words_read, it.words_read)
        return out

    def give(self, it: Seen, key: str, request: Any, tail: list[Tail], action: str, obj: str | None = None, confirm: bool = False, must_change: bool = True) -> tuple[bool, Written | None]:
        """Words that do something to the document, or a refusal in words, and then nothing is stored."""
        if not has_reader(it):
            raise ApiError("command_refused", "SCRIBE has no reader for this subject yet.", reason="no_reader")
        if len(it.words) > it.words_read:
            raise ApiError("command_refused", "There are words that have not been compiled yet. Compile first.", reason="compile_first")
        use = it.use(all_new=False)
        r = ask(self.compiler, it, use, tail)
        if r.words[-1].confirm:
            said = r.words[-1].say
            tail = [*tail, Tail("yes", "answer", None, "button")]
            r = ask(self.compiler, it, use, tail)  # what a yes would do is known before it is asked for
            if r.words[-1].state != "refused" and not confirm:
                raise ApiError("confirmation_needed", said, say=said)
        last = r.words[-1]
        if last.state == "refused" or (must_change and not last.changed):
            raise ApiError("command_refused", last.say, reason=last.code or "no_change", say=last.say)
        with self.db.user_session(self.user) as s:
            w = Writer(s, self.user, it, self.compiler.engine)
            out: list[Written] = []

            def work(*_: Any) -> None:
                w.lock()
                w.add(tail)
                done, ids, _ = w.objects(r, everything=False)
                n = len(it.words) + len(tail)
                w.version(action, obj, sorted(use | set(range(len(it.words) + 1, n + 1))))
                w.keep(r, done, ids, n, n)
                out.append(done)
            new, _, _ = Documents(s, self.user).once(key, request, it.doc, work)
        return new, out[0] if out else None


# --- what the endpoints show -------------------------------------------------------------------------------------------------

def compilation(it: Seen, engine: str) -> dict[str, Any]:
    c, got = it.compilation, (it.compilation or {}).get("result") or {}
    said = {w["seq"]: w for w in got.get("words", [])}
    upto = c["words"] if c else 0
    is_current = bool(c) and c["state"] == it.state and upto == len(it.words)
    words = []
    for w in it.words:
        x = said.get(w["seq"], {}) if w["seq"] <= upto else {}
        words.append({"seq": w["seq"], "kind": w["kind"], "given": w["given"], "read_as": x.get("read_as"), "state": x.get("state", "not-compiled"),
                      "reason": x["say"] if x.get("state") in ("unread", "refused", "set-aside") else None, "say": x.get("say")})
    return {"compiled": bool(c), "current": is_current, "same_engine": bool(c) and c["engine"] == engine, "reader": has_reader(it), "semantic_lock": it.lock, "words": words,
            "questions": got.get("questions", []) if is_current else [], "stale": got.get("stale", []) if is_current else [], "kept_as_edited": got.get("kept", []) if is_current else []}


def transformations(it: Seen) -> list[dict[str, Any]]:
    """Every object with what it was made from, and every change of wording. Held ones have `decisions`."""
    words = {w["seq"]: w["text"] for w in it.words}
    out = []
    for o in it.objects:
        out.append({"id": f"object-{o['id']}", "object_id": o["id"], "what": "object", "class": o["transform"], "status": "applied", "actor": o["actor"],
                    "before": " ".join(units(words.get(r["id"], ""), *r["span"]) for r in o["source"]) or None, "after": plain(o), "reasons": [], "decisions": [], "by": None})
    c = it.compilation
    if c and c["state"] == it.state:
        for x in c["result"].get("changes", []):
            out.append({"id": x["id"], "object_id": x.get("object_id"), "what": "cut" if x["id"].startswith("cut-") else "wording", "class": x["class"], "status": x["status"],
                        "actor": "ai_proposal", "before": x["before"], "after": x["after"], "reasons": x["reasons"], "decisions": sorted(x["decide"]), "by": x["by"], "name": x.get("name")})
    used = set(it.used)
    picked = {w["about"].split("|")[1]: int(w["about"].split("|")[2]) for w in it.words if (w["about"] or "").startswith("reading|") and w["seq"] in used}
    for r in it.readings:
        status = "accepted" if r["id"] in picked else r["status"]
        out.append({"id": f"ai-{r['id']}", "object_id": (it.by_key.get(r["object_key"]) or {}).get("id"), "what": "reading", "class": "T4", "status": status, "actor": "ai_proposal",
                    "before": r["words"], "after": None, "readings": r["shown"], "picked": picked.get(r["id"]), "by": r["model"],
                    "reasons": ["An AI suggested this. Nothing has checked it, and it is never Verified."], "decisions": ["accept", "reject"] if status == "held" else []})
    return out


def plain(o: dict[str, Any]) -> str:
    """An object's payload as text."""
    p = o["payload"]
    match o["kind"]:
        case "equation": return p["latex"]
        case "list": return "\n".join(p["items"])
        case "diagram": return ", ".join(p["labels"]) + (f"\n{o['description']}" if o["description"] else "")
        case "graph": return o["description"] or f"{p['y_label']} against {p['x_label']}, {len(p['points'])} points"
        case "code": return p["code"]
    return p["text"]


def one(it: Seen, obj: UUID) -> dict[str, Any]:
    for o in it.objects:
        if o["id"] == str(obj):
            return o
    raise not_found()


def speech(o: dict[str, Any], level: str) -> dict[str, Any]:
    said = ((o["air"] or {}).get("speech") or {}).get(level)
    return {"object_id": o["id"], "level": level, "text": said if said is not None else plain(o), "from": "compiler" if said is not None else "payload",
            "validation": {"state": o["validation_state"], "verdict": o["verdict"]}}


def provenance(it: Seen, o: dict[str, Any]) -> dict[str, Any]:
    words = {w["seq"]: w for w in it.words}
    return {"object_id": o["id"], "transform": o["transform"], "actor": o["actor"], "made_by_hand": o["air"] is None,
            "sources": [{"seq": r["id"], "span": r["span"], "text": units(words[r["id"]]["text"], *r["span"]), "kind": words[r["id"]]["kind"], "given": words[r["id"]]["given"],
                         "language": words[r["id"]]["language"]} for r in o["source"] if r["id"] in words],
            "derived_from": [{"object_id": (it.by_key.get(k) or {}).get("id")} for k in (o["air"] or {}).get("depends", [])]}
