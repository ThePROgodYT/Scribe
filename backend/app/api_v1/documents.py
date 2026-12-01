"""Documents, their words, objects and history (M13). Every query names the owner and also runs under row security.

Every change locks its document first, so that changes to one document happen one after another, and counts up the
document's version, which is the base of the next change. A change of the objects also makes a version of the history; what
that holds and where undo and redo go is worked out by the database (migration 0002).
"""
from __future__ import annotations

import base64
import binascii
import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..trust.canonical import H
from .errors import ApiError
from .payloads import invalid, read_payload

EXCERPT = 200
KEYS_KEPT = 2000  # for a day at most


def not_found() -> ApiError:
    return ApiError("not_found", "Not found.")


def path_id(v: str) -> UUID:
    """One spelling of an id. Anything else is as unknown as an unknown id."""
    try:
        u = UUID(v)
    except ValueError:
        raise not_found() from None
    if str(u) != v:
        raise not_found()
    return u


def _time(t: datetime | str | None) -> str | None:
    t = datetime.fromisoformat(t) if isinstance(t, str) else t
    return t and t.astimezone(UTC).isoformat()


class Documents:
    """The documents of one user, in one transaction."""

    def __init__(self, s: Session, user: UUID):
        self.s, self.user = s, user

    def _all(self, sql: str, **kw: Any) -> list[Any]:
        return list(self.s.execute(text(sql), {"u": self.user, **kw}).mappings())

    def _one(self, sql: str, **kw: Any) -> Any:
        rows = self._all(sql, **kw)
        return rows[0] if rows else None

    def _do(self, sql: str, **kw: Any) -> int:
        return self.s.execute(text(sql), {"u": self.user, **kw}).rowcount

    # --- reading ------------------------------------------------------------------------------------
    _SUMMARY = f"""d.id, d.title, d.subject, d.language, d.status, d.favourite, d.mode, d.version, d.created_at, d.updated_at, d.deleted_at,
      (select left(w.text, {EXCERPT}) from scribe.document_words w where w.user_id = d.user_id and w.document_id = d.id and w.seq = 1) as excerpt,
      (select count(*) from scribe.objects o where o.user_id = d.user_id and o.document_id = d.id) as object_count"""

    @staticmethod
    def _summary(r: Any) -> dict[str, Any]:
        return {"id": str(r["id"]), **{k: r[k] for k in ("title", "subject", "language", "status", "favourite", "mode")}, "excerpt": r["excerpt"] or "",
                "object_count": r["object_count"], "version": r["version"], **{k: _time(r[k]) for k in ("created_at", "updated_at", "deleted_at")}}

    def summary(self, doc: UUID) -> dict[str, Any]:
        r = self._one(f"select {self._SUMMARY} from scribe.documents d where d.user_id = :u and d.id = :d", d=doc)
        if r is None:
            raise not_found()
        return self._summary(r)

    def get(self, doc: UUID) -> dict[str, Any]:
        """In one statement, so that the parts belong together whatever is written meanwhile."""
        r = self._one(f"""select {self._SUMMARY}, h.number, h.redo,
            exists (select 1 from scribe.versions v where v.user_id = :u and v.document_id = d.id and v.state = h.undo_to) as can_undo,
            exists (select 1 from scribe.versions v where v.user_id = :u and v.document_id = d.id and v.state = h.redo[cardinality(h.redo)]) as can_redo,
            (select coalesce(jsonb_agg(jsonb_build_object('seq', w.seq, 'text', w.text, 'language', w.language, 'received_at', w.created_at) order by w.seq), '[]')
              from scribe.document_words w where w.user_id = :u and w.document_id = d.id) as words,
            (select coalesce(jsonb_agg(to_jsonb(o) order by o.position), '[]') from scribe.objects o where o.user_id = :u and o.document_id = d.id) as objects
          from scribe.documents d left join lateral
            (select v.number, v.undo_to, v.redo from scribe.versions v where v.user_id = :u and v.document_id = d.id order by v.number desc limit 1) h on true
          where d.user_id = :u and d.id = :d""", d=doc)
        if r is None:
            raise not_found()
        return {**self._summary(r), "words": [{**w, "received_at": _time(w["received_at"])} for w in r["words"]], "objects": [_object(o) for o in r["objects"]],
                "history": {"number": r["number"], "can_undo": r["can_undo"], "can_redo": r["can_redo"]}}

    def list(self, q: dict[str, Any]) -> dict[str, Any]:
        column = {"created": "created_at", "updated": "updated_at"}[q["sort"]]
        where, kw = ["d.user_id = :u", "d.deleted_at is " + ("not null" if q["bin"] else "null")], {"n": q["limit"] + 1}
        for name, sql in (("subject", "d.subject = :subject"), ("favourite", "d.favourite = :favourite"), ("updated_from", "d.updated_at >= :updated_from"),
                          ("updated_to", "d.updated_at < :updated_to"), ("q", r"d.title ilike :q escape '\'")):
            if q.get(name) is not None:
                where.append(sql)
                kw[name] = "%" + q[name].replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%" if name == "q" else q[name]
        scope = H([q["sort"], *(str(q.get(k)) for k in ("subject", "favourite", "bin", "updated_from", "updated_to", "q"))])[:16]
        if q.get("cursor"):
            kw["at"], kw["last"] = _read_cursor(q["cursor"], scope)
            where.append(f"(d.{column}, d.id) < (:at, :last)")
        rows = self._all(f"select {self._SUMMARY} from scribe.documents d where {' and '.join(where)} order by d.{column} desc, d.id desc limit :n", **kw)
        page = rows[:q["limit"]]
        more = _cursor(page[-1][column], page[-1]["id"], scope) if len(rows) > len(page) else None
        return {"items": [self._summary(r) for r in page], "next_cursor": more}

    # --- writing --------------------------------------------------------------------------------------
    def _lock(self, doc: UUID, base: int, binned: bool | None = False, how: str = "no key update") -> None:
        r = self._one(f"select version, deleted_at from scribe.documents where user_id = :u and id = :d for {how}", d=doc)
        if r is None:
            raise not_found()
        if r["version"] != base:
            raise ApiError("stale_base", "This was changed elsewhere. Read it again and repeat the change.", head_version=r["version"])
        if binned is False and r["deleted_at"] is not None:
            raise ApiError("in_bin", "This document is in the bin. Restore it first.")
        if binned is True and r["deleted_at"] is None:
            raise ApiError("not_in_bin", "This document is not in the bin.")

    def _touch(self, doc: UUID) -> None:
        self._do("update scribe.documents set title = title where user_id = :u and id = :d", d=doc)  # the trigger counts the version

    def _version(self, doc: UUID, action: str, obj: UUID | None = None, target: int | None = None) -> None:
        self._do("insert into scribe.versions (user_id, document_id, action, object_id, target) values (:u, :d, :a, :o, :t)", d=doc, a=action, o=obj, t=target)
        if action not in ("created", "duplicated"):
            self._touch(doc)

    def once(self, key: str, request: Any, doc: UUID | None, work: Callable[[UUID, UUID], None]) -> tuple[bool, UUID, UUID | None]:
        """Does the work once for this key: (whether it was done now, the document, the new object). Two calls at once: one waits for the other."""
        new, obj, digest = doc or uuid4(), uuid4(), H(request)
        got = self._do("insert into scribe.idempotency_keys (user_id, key, request_hash, document_id, object_id) values (:u, :k, :h, :d, :o) on conflict do nothing",
                       k=key, h=digest, d=new, o=obj)
        if not got:
            r = self._one("select request_hash, document_id, object_id from scribe.idempotency_keys where user_id = :u and key = :k", k=key)
            if r is None:
                raise ApiError("busy", "Retry shortly.")
            if r["request_hash"] != digest:
                raise ApiError("idempotency_key_reused", "This Idempotency-Key was used for another request.")
            return False, r["document_id"], r["object_id"]
        self._do("delete from scribe.idempotency_keys where user_id = :u and key <> :k and (created_at < now() - interval '1 day' or id in (select id from "
                 "scribe.idempotency_keys where user_id = :u order by created_at desc, id offset :n))", k=key, n=KEYS_KEPT)
        work(new, obj)
        return True, new, obj

    def create(self, doc: UUID, title: str, subject: str, language: str, words: str | None, words_language: str | None) -> None:
        self._do("insert into scribe.documents (id, user_id, title, subject, language, semantic_lock) values (:d, :u, :t, :s, :l, "
                 "coalesce((select p.semantic_lock from scribe.user_preferences p where p.user_id = :u), true))", d=doc, t=title, s=subject, l=language)
        if words is not None:
            self._add_words(doc, words, words_language or language)
        self._version(doc, "created")

    def _add_words(self, doc: UUID, words: str, language: str, kind: str = "dictation") -> None:
        self._do("insert into scribe.document_words (user_id, document_id, text, language, kind) values (:u, :d, :w, :l, :k)", d=doc, w=words, l=language, k=kind)

    def add_words(self, doc: UUID, base: int, words: str, language: str, kind: str = "dictation") -> None:
        self._lock(doc, base)
        self._add_words(doc, words, language, kind)
        self._touch(doc)

    def change(self, doc: UUID, base: int, changes: dict[str, Any]) -> None:
        self._lock(doc, base)
        self._do(f"update scribe.documents set {', '.join(f'{k} = :{k}' for k in changes)} where user_id = :u and id = :d", d=doc, **changes)

    def duplicate(self, source: UUID, base: int, doc: UUID, title: str | None) -> None:
        self._lock(source, base, how="share")  # it can be neither changed nor deleted until this is done
        self._do("insert into scribe.documents (id, user_id, title, subject, language, semantic_lock, words_read) select :d, user_id, "
                 "coalesce(cast(:t as text), left(title, 195) || ' copy'), subject, language, semantic_lock, words_read from scribe.documents where user_id = :u and id = :from", d=doc, t=title, **{"from": source})
        self._do("insert into scribe.document_words (user_id, document_id, text, language, kind, about, given, locked) "
                 "select user_id, cast(:d as uuid), text, language, kind, about, given, locked from scribe.document_words "
                 "where user_id = :u and document_id = :from order by seq", d=doc, **{"from": source})
        head = self._one("select id from scribe.versions where user_id = :u and document_id = :d order by number desc limit 1", d=source)
        self._copy(doc, head["id"])
        self._version(doc, "duplicated")

    def _copy(self, doc: UUID, version: UUID) -> None:
        """The objects of a version. The database fills in everything, from the version, without any verdict."""
        self._do("insert into scribe.objects (user_id, document_id, from_version, from_object) select v.user_id, cast(:d as uuid), v.id, cast(e ->> 'id' as uuid) "
                 "from scribe.versions v, jsonb_array_elements(v.snapshot) e where v.user_id = :u and v.id = :v", d=doc, v=version)

    def bin(self, doc: UUID, base: int) -> None:
        self._lock(doc, base)
        self._do("update scribe.documents set deleted_at = now() where user_id = :u and id = :d", d=doc)

    def unbin(self, doc: UUID, base: int) -> None:
        self._lock(doc, base, binned=True)
        self._do("update scribe.documents set deleted_at = null where user_id = :u and id = :d", d=doc)

    def delete(self, doc: UUID, base: int) -> None:
        self._lock(doc, base, binned=True, how="update")
        self._do("delete from scribe.documents where user_id = :u and id = :d", d=doc)

    # --- objects ----------------------------------------------------------------------------------------
    def _order(self, doc: UUID) -> list[UUID]:
        return [r["id"] for r in self._all("select id from scribe.objects where user_id = :u and document_id = :d order by position", d=doc)]

    def _place(self, doc: UUID, ids: list[UUID]) -> None:
        self._do("update scribe.objects o set position = n.position from unnest(cast(:ids as uuid[])) with ordinality n (id, position) "
                 "where o.user_id = :u and o.document_id = :d and o.id = n.id and o.position <> n.position", d=doc, ids=ids)

    def add_object(self, doc: UUID, obj: UUID, base: int, kind: str, payload: str, title: str, description: str, spoken_names: list[str],
                   after: UUID | None, last: bool) -> None:
        self._lock(doc, base)
        ids = self._order(doc)
        if after is not None and after not in ids:
            raise invalid(("body", "after"), "not an object of this document")
        self._do("insert into scribe.objects (id, user_id, document_id, kind, title, description, payload, spoken_names, position) "
                 "values (:o, :u, :d, :k, :t, :e, cast(:p as jsonb), cast(:n as text[]), :at)",
                 o=obj, d=doc, k=kind, t=title, e=description, p=payload, n=spoken_names, at=len(ids) + 1)
        ids.insert(len(ids) if last else 0 if after is None else ids.index(after) + 1, obj)
        self._place(doc, ids)
        self._version(doc, "object_added", obj)

    def change_object(self, doc: UUID, obj: UUID, base: int, changes: dict[str, Any]) -> None:
        self._lock(doc, base)
        r = self._one("select kind from scribe.objects where user_id = :u and document_id = :d and id = :o", d=doc, o=obj)
        if r is None:
            raise not_found()
        if "payload" in changes:
            changes["payload"] = read_payload(r["kind"], changes["payload"])
        cast = {"payload": "cast(:payload as jsonb)", "spoken_names": "cast(:spoken_names as text[])"}
        self._do(f"update scribe.objects set {', '.join(f'{k} = {cast.get(k, f':{k}')}' for k in changes)} where user_id = :u and document_id = :d and id = :o",
                 d=doc, o=obj, **changes)
        self._version(doc, "object_changed", obj)

    def remove_object(self, doc: UUID, obj: UUID, base: int) -> None:
        self._lock(doc, base)
        if not self._do("delete from scribe.objects where user_id = :u and document_id = :d and id = :o", d=doc, o=obj):
            raise not_found()
        self._place(doc, self._order(doc))
        self._version(doc, "object_removed", obj)

    def reorder(self, doc: UUID, base: int, ids: list[UUID]) -> None:
        self._lock(doc, base)
        if len(set(ids)) != len(ids) or set(ids) != set(self._order(doc)):
            raise invalid(("body", "ids"), "every object of this document once")
        self._place(doc, ids)
        self._version(doc, "objects_reordered")

    # --- history ----------------------------------------------------------------------------------------
    def versions(self, doc: UUID, limit: int, before: int | None) -> dict[str, Any]:
        if self._one("select 1 as here from scribe.documents where user_id = :u and id = :d", d=doc) is None:
            raise not_found()
        rows = self._all("select number, action, object_id, target, title, object_count, created_at from scribe.versions where user_id = :u and document_id = :d "
                         "and (cast(:b as integer) is null or number < :b) order by number desc limit :n", d=doc, b=before, n=limit + 1)
        page = rows[:limit]
        return {"items": [_version(r) for r in page], "next_before": page[-1]["number"] if len(rows) > limit else None}

    def version(self, doc: UUID, number: int) -> dict[str, Any]:
        r = self._one("select number, action, object_id, target, title, object_count, created_at, snapshot from scribe.versions "
                      "where user_id = :u and document_id = :d and number = :n", d=doc, n=number)
        if r is None:
            raise not_found()
        return {**_version(r), "objects": [_object(o) for o in r["snapshot"]]}

    def restore(self, doc: UUID, base: int, number: int) -> None:
        self._lock(doc, base)
        r = self._one("select id from scribe.versions where user_id = :u and document_id = :d and number = :n", d=doc, n=number)
        if r is None:
            raise not_found()
        self._replace(doc, r["id"], "restored", number)

    def undo(self, doc: UUID, base: int, redo: bool) -> None:
        self._lock(doc, base)
        r = self._one(f"""select v.id from scribe.versions v where v.user_id = :u and v.document_id = :d and v.state =
            (select {'h.redo[cardinality(h.redo)]' if redo else 'h.undo_to'} from scribe.versions h where h.user_id = :u and h.document_id = :d order by h.number desc limit 1)
          order by v.number desc limit 1""", d=doc)
        if r is None:
            raise ApiError("nothing_to_redo" if redo else "nothing_to_undo", f"There is nothing left to {'redo' if redo else 'undo'}.")
        self._replace(doc, r["id"], "redone" if redo else "undone")

    def _replace(self, doc: UUID, version: UUID, action: str, target: int | None = None) -> None:
        self._do("delete from scribe.objects where user_id = :u and document_id = :d", d=doc)
        self._copy(doc, version)
        self._version(doc, action, target=target)


def _object(o: dict[str, Any]) -> dict[str, Any]:
    return {**{k: o[k] for k in ("id", "kind", "title", "description", "payload", "spoken_names", "position")},
            "provenance": {"transform": o["transform"], "actor": o["actor"], "sources": o["source"]},
            "validation": {"state": o["validation_state"], "verdict": o["verdict"], "checks": o["checks"]}}


def _version(r: Any) -> dict[str, Any]:
    return {"number": r["number"], "action": r["action"], "object_id": r["object_id"] and str(r["object_id"]), "target": r["target"], "title": r["title"],
            "object_count": r["object_count"], "created_at": _time(r["created_at"])}


# --- the place in a list: the last row seen, and the filters it belongs to ---------------------------------

def _cursor(at: datetime, last: UUID, scope: str) -> str:
    return base64.urlsafe_b64encode(json.dumps([at.astimezone(UTC).isoformat(), str(last), scope]).encode()).decode().rstrip("=")


def _read_cursor(c: str, scope: str) -> tuple[datetime, UUID]:
    try:
        at, last, of = json.loads(base64.b64decode(c + "=" * (-len(c) % 4), altchars=b"-_", validate=True))
        out = datetime.fromisoformat(at), UUID(last)
        if of == scope and out[0].tzinfo is not None:
            return out
    except (ValueError, TypeError, AttributeError, binascii.Error, RecursionError):
        pass
    raise invalid(("query", "cursor"), "not a cursor of this list with these filters")
