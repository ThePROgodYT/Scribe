"""The connection of a request: one transaction, as the unprivileged role, with the user's id set for that transaction only."""
from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from uuid import UUID

import psycopg
from sqlalchemy import create_engine, event, exc, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.orm import Session

from .errors import ApiError, in_exam_now, not_configured
from .models import LIMITS

log = logging.getLogger("scribe.api_v1")

# What the connected role must not be: anything row security would not hold, or that could become such a role.
_ROLE = """
select r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication or session_user <> current_user
    or exists (select 1 from pg_catalog.pg_auth_members m where m.member = r.oid)
    or exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'scribe' and c.relowner = r.oid)
    or exists (select 1 from pg_catalog.pg_namespace n where n.nspname = 'scribe' and n.nspowner = r.oid)
    or exists (select 1 from pg_catalog.pg_database d where d.datname = pg_catalog.current_database() and d.datdba = r.oid)
from pg_catalog.pg_roles r where r.rolname = current_user"""


EXAM_STATES = {"SCX02": ("candidate_busy", "The candidate cannot start now: their account already sits an exam."),
               "SCX03": ("candidate_not_ready", "The candidate has not said that they are ready in the last hour, or has not joined yet.")}


class UnsafeRole(Exception):
    """The database role could get around row security, so it is not used."""


def sqlalchemy_url(url: str) -> URL:
    if url.startswith("postgres://"):
        url = "postgresql" + url[len("postgres"):]
    return make_url(url).set(drivername="postgresql+psycopg")


class Database:
    def __init__(self, url: str, pool_size: int = 5, pool_timeout: float = 5, statement_timeout_ms: int = 10_000, check_role: bool = True,
                 role: str | None = None):
        """role: the one role this connection may be."""
        self._timeout, self._role = str(statement_timeout_ms), role
        self.engine = create_engine(
            sqlalchemy_url(url), pool_size=pool_size, max_overflow=0, pool_timeout=pool_timeout, pool_pre_ping=True, pool_recycle=1800,
            pool_reset_on_return=None, hide_parameters=True, isolation_level="READ COMMITTED",
            connect_args={"connect_timeout": 5, "prepare_threshold": None, "application_name": "scribe-api"})
        if check_role:
            event.listen(self.engine, "connect", self._on_connect)
        event.listen(self.engine, "reset", self._on_reset)

    def _on_connect(self, conn: psycopg.Connection, _: Any) -> None:
        row = conn.execute(_ROLE).fetchone()
        other = self._role and conn.execute("select current_user::text").fetchone() != (self._role,)
        conn.rollback()
        if row is None or row[0] or other:
            raise UnsafeRole("the database role is not allowed to serve requests")
        Database._clean(conn)  # a session pooler may hand over a connection that another client used

    @staticmethod
    def _on_reset(conn: psycopg.Connection, _: Any, state: Any) -> None:
        """Nothing a request left on the connection (settings, cursors, temporary tables) stays. An error here drops it."""
        if not state.terminate_only:
            Database._clean(conn)

    @staticmethod
    def _clean(conn: psycopg.Connection) -> None:
        conn.rollback()
        conn.autocommit = True
        conn.execute("discard all")
        conn.autocommit = False

    def check_role(self) -> None:
        with self.engine.connect():
            pass

    @contextmanager
    def user_session(self, user_id: UUID, in_exam: bool = False) -> Iterator[Session]:
        """in_exam: whether this may be done while the user sits an exam. Otherwise it is refused then (and the policies show nothing)."""
        if type(user_id) is not UUID or not user_id.int:
            raise TypeError("a session belongs to a user")
        with self._transaction() as s:
            me = "select set_config('scribe.user_id', :u, true)"
            if in_exam:
                s.execute(text(me), {"u": str(user_id)})
            # the user first, and then the gate, which takes the lock that the start of a sitting waits for
            elif s.execute(text(f"with me as materialized ({me} as id) select scribe.practice_gate() from me where id <> ''"), {"u": str(user_id)}).scalar() is not False:
                raise in_exam_now()
            yield s

    @contextmanager
    def exam_session(self, user_id: UUID, invite: str | None = None) -> Iterator[Session]:
        """As scribe_exam. invite: the hash of a code that the user gave; its exam can be seen in this transaction."""
        with self.user_session(user_id, in_exam=True) as s:
            s.execute(text("select set_config('scribe.invite', :i, true)"), {"i": invite or ""})
            yield s

    @contextmanager
    def anonymous(self) -> Iterator[Session]:
        """No user: every user table looks empty. For the readiness check."""
        with self._transaction() as s:
            yield s

    @contextmanager
    def _transaction(self) -> Iterator[Session]:
        try:
            with Session(self.engine, autoflush=False) as s, s.begin():
                s.execute(text("select set_config('statement_timeout', :t, true), set_config('lock_timeout', :t, true), "
                               "set_config('idle_in_transaction_session_timeout', '60000', true), set_config('search_path', 'pg_catalog, pg_temp', true)"),
                          {"t": self._timeout})
                yield s
        except UnsafeRole:
            log.error("SCRIBE_DATABASE_URL, SCRIBE_COMPILER_DATABASE_URL, SCRIBE_ERASER_DATABASE_URL or SCRIBE_EXAM_DATABASE_URL: this role could get around row security (superuser, BYPASSRLS, owner, or member of another role). Refused.")
            raise not_configured("database_role") from None
        except exc.TimeoutError:
            raise ApiError("busy", "Too many requests at once; retry shortly.") from None
        except (exc.SQLAlchemyError, psycopg.Error) as e:
            raise _translate(e) from None

    def close(self) -> None:
        self.engine.dispose()


def _translate(e: Exception) -> ApiError:
    """No message of the database leaves here: it can quote the values of a row."""
    orig = getattr(e, "orig", None) or e
    state = getattr(orig, "sqlstate", None)
    log.warning("database error %s %s", type(orig).__name__, state)
    if state in ("57014", "55P03", "40001", "40P01", "53300"):
        return ApiError("busy", "The database took too long; retry shortly.")
    if state in ("42P01", "3F000", "42883"):
        return ApiError("not_ready", "The database has not been set up.")
    if state in LIMITS:
        which, most = LIMITS[state]
        return ApiError("limit_reached", f"The limit of {which} was reached. Nothing was stored.", limit=which, max=most)
    if state == "SCX01":
        return in_exam_now()
    if state in EXAM_STATES:
        return ApiError("exam_refused", EXAM_STATES[state][1], reason=EXAM_STATES[state][0])
    if state == "42501":
        return ApiError("policy_forbidden", "The database refused this.", reason="storage_refused")
    if isinstance(e, (exc.OperationalError, exc.InterfaceError)) or isinstance(orig, (psycopg.OperationalError, psycopg.InterfaceError)) \
            or getattr(e, "connection_invalidated", False):
        return ApiError("database_unavailable", "Nothing was stored; retry shortly.")
    return ApiError("internal_error", "The call failed and nothing was stored.")
