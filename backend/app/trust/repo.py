"""Storage behind an interface, so SQLite can be replaced (supabase/migrations/001_init.sql is the target).

One Tx is one serialised write transaction: everything a call reads and writes happens inside it, so two
writers at the same base_seq cannot both succeed.
"""
from __future__ import annotations

import sqlite3
from abc import ABC, abstractmethod
from collections.abc import Iterator
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .canonical import canonical, dumps_ascii, loads


class StorageRefused(Exception):
    """The database itself refused a write (a trigger or a constraint)."""


@dataclass(frozen=True)
class Document:
    id: str
    mode: str
    session_id: str | None
    question_id: str | None
    key_hash: str | None


@dataclass(frozen=True)
class SessionRow:
    id: str
    mode: str
    state: str
    data: dict[str, Any]


class Tx(ABC):
    @abstractmethod
    def add_document(self, d: Document, ts: int) -> None: ...
    @abstractmethod
    def document(self, id: str) -> Document | None: ...
    @abstractmethod
    def session_documents(self, session_id: str) -> list[Document]: ...
    @abstractmethod
    def ledger(self, document_id: str) -> list[dict[str, Any]]: ...
    @abstractmethod
    def append_ledger(self, document_id: str, entry: dict[str, Any]) -> None: ...
    @abstractmethod
    def ops(self, document_id: str) -> list[dict[str, Any]]: ...
    @abstractmethod
    def append_ops(self, document_id: str, ops: list[dict[str, Any]]) -> None: ...
    @abstractmethod
    def add_session(self, s: SessionRow, ts: int) -> None: ...
    @abstractmethod
    def session(self, id: str) -> SessionRow | None: ...
    @abstractmethod
    def open_sessions(self) -> list[SessionRow]:
        """The sittings stored as live or paused."""
    @abstractmethod
    def save_session(self, id: str, state: str, data: dict[str, Any]) -> None: ...
    @abstractmethod
    def session_log(self, session_id: str) -> list[dict[str, Any]]: ...
    @abstractmethod
    def append_session_log(self, session_id: str, entries: list[dict[str, Any]]) -> None: ...
    @abstractmethod
    def add_token(self, jti: str, session_id: str, role: str, exp: int, ts: int) -> None: ...
    @abstractmethod
    def token(self, jti: str) -> tuple[str, str, str | None] | None:
        """(session id, role, revocation reason) of an issued token."""
    @abstractmethod
    def revoke_tokens(self, session_id: str, role: str, reason: str, ts: int) -> None: ...
    @abstractmethod
    def remembered(self, scope: str, key: str) -> tuple[str, dict[str, Any]] | None: ...
    @abstractmethod
    def remember(self, scope: str, key: str, request_hash: str, response: dict[str, Any]) -> None: ...


class Repository(ABC):
    @abstractmethod
    def write(self) -> AbstractContextManager[Tx]:
        """Commits on normal exit, rolls back on an exception."""


_OPT = ("label", "path", "attr", "node", "after", "before")


class _SqliteTx(Tx):
    def __init__(self, db: sqlite3.Connection):
        self.db = db

    def _run(self, sql: str, args: tuple = ()) -> None:
        try:
            self.db.execute(sql, args)
        except sqlite3.IntegrityError as e:
            raise StorageRefused(str(e)[:120]) from None

    def add_document(self, d: Document, ts: int) -> None:
        self._run("insert into documents values (?,?,?,?,?,?)", (d.id, d.mode, d.session_id, d.question_id, d.key_hash, ts))

    _DOC = "select id, mode, session_id, question_id, key_hash from documents "

    def document(self, id: str) -> Document | None:
        r = self.db.execute(self._DOC + "where id = ?", (id,)).fetchone()
        return Document(*r) if r else None

    def session_documents(self, session_id: str) -> list[Document]:
        return [Document(*r) for r in self.db.execute(self._DOC + "where session_id = ?", (session_id,))]

    def ledger(self, document_id: str) -> list[dict[str, Any]]:
        rows = self.db.execute("select seq, ts, layer, source, kind, text, prev_hash, hash from ledger "
                               "where document_id = ? order by seq", (document_id,))
        return [{"seq": r[0], "ts": r[1], "layer": r[2], "source": loads(r[3]), "kind": r[4], "text": loads(r[5]),
                 "prevHash": r[6], "hash": r[7]} for r in rows]

    def append_ledger(self, document_id: str, e: dict[str, Any]) -> None:
        self._run("insert into ledger values (?,?,?,?,?,?,?,?,?)",
                  (document_id, e["seq"], e["ts"], e["layer"], dumps_ascii(e["source"]), e["kind"],
                   dumps_ascii(e["text"]), e["prevHash"], e["hash"]))

    def ops(self, document_id: str) -> list[dict[str, Any]]:
        cur = self.db.execute("select seq, grp, kind, target, transform, actor, inverse, ts, prev_hash, hash, "
                              "label, path, attr, node, after, before from ops where document_id = ? order by seq",
                              (document_id,))
        out = []
        for r in cur:
            op = {"seq": r[0], "group": r[1], "kind": r[2], "target": loads(r[3]), "transform": r[4], "actor": r[5],
                  "inverse": loads(r[6]), "ts": r[7], "prevHash": r[8], "hash": r[9]}
            op |= {k: loads(v) for k, v in zip(_OPT, r[10:]) if v is not None}
            out.append(op)
        return out

    def append_ops(self, document_id: str, ops: list[dict[str, Any]]) -> None:
        for o in ops:
            opt = {k: dumps_ascii(o[k]) if k in o else None for k in _OPT}
            self._run("insert into ops (document_id, seq, grp, kind, target, transform, actor, label, path, attr, node, "
                      "after, before, inverse, ts, prev_hash, hash) values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (document_id, o["seq"], o["group"], o["kind"], dumps_ascii(o["target"]), o["transform"], o["actor"],
                       *(opt[k] for k in _OPT), dumps_ascii(o["inverse"]), o["ts"], o["prevHash"], o["hash"]))

    def add_session(self, s: SessionRow, ts: int) -> None:
        # the row is always born a draft (trigger); save_session moves it on
        self._run("insert into sessions values (?,?,'draft',?,?)", (s.id, s.mode, ts, dumps_ascii(s.data)))

    def session(self, id: str) -> SessionRow | None:
        r = self.db.execute("select id, mode, state, data from sessions where id = ?", (id,)).fetchone()
        return SessionRow(r[0], r[1], r[2], loads(r[3])) if r else None

    def open_sessions(self) -> list[SessionRow]:
        rows = self.db.execute("select id, mode, state, data from sessions where state in ('live', 'paused')").fetchall()
        return [SessionRow(r[0], r[1], r[2], loads(r[3])) for r in rows]

    def save_session(self, id: str, state: str, data: dict[str, Any]) -> None:
        self._run("update sessions set state = ?, data = ? where id = ?", (state, dumps_ascii(data), id))

    def session_log(self, session_id: str) -> list[dict[str, Any]]:
        return [loads(r[0]) for r in
                self.db.execute("select entry from session_log where session_id = ? order by seq", (session_id,))]

    def append_session_log(self, session_id: str, entries: list[dict[str, Any]]) -> None:
        for e in entries:
            self._run("insert into session_log values (?,?,?,?,?)",
                      (session_id, e["seq"], dumps_ascii(e), e["prevHash"], e["hash"]))

    def add_token(self, jti: str, session_id: str, role: str, exp: int, ts: int) -> None:
        self._run("insert into tokens values (?,?,?,?,?)", (jti, session_id, role, exp, ts))

    def token(self, jti: str) -> tuple[str, str, str | None] | None:
        return self.db.execute("select t.session_id, t.role, r.reason from tokens t left join revocations r on r.jti = t.jti "
                               "where t.jti = ?", (jti,)).fetchone()

    def revoke_tokens(self, session_id: str, role: str, reason: str, ts: int) -> None:
        self._run("insert into revocations select jti, ?, ? from tokens where session_id = ? and role = ? "
                  "and jti not in (select jti from revocations)", (reason, ts, session_id, role))

    def remembered(self, scope: str, key: str) -> tuple[str, dict[str, Any]] | None:
        r = self.db.execute("select request_hash, response from idempotency where scope = ? and key = ?", (scope, key)).fetchone()
        return (r[0], loads(r[1])) if r else None

    def remember(self, scope: str, key: str, request_hash: str, response: dict[str, Any]) -> None:
        self._run("insert into idempotency values (?,?,?,?)", (scope, key, request_hash, canonical(response)))


class SqliteRepository(Repository):
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = self._connect()
        try:
            db.execute("pragma journal_mode = wal")
            db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
        finally:
            db.close()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.execute("pragma foreign_keys = on")
        db.execute("pragma recursive_triggers = on")
        db.execute("pragma synchronous = full")
        return db

    @contextmanager
    def write(self) -> Iterator[Tx]:
        db = self._connect()
        try:
            db.execute("begin immediate")
            try:
                yield _SqliteTx(db)
                db.execute("commit")
            except BaseException:
                db.execute("rollback")
                raise
        finally:
            db.close()
