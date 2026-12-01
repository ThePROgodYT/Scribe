"""A real PostgreSQL for the tests: one throwaway server per major version, one migrated template, a copy per test."""
from __future__ import annotations

import atexit
import os
import secrets
import shutil
import tempfile
from itertools import count
from pathlib import Path

import psycopg
import pytest
from psycopg import sql

from app.api_v1 import bootstrap, migrate
from devtools import localpg

# 16 always. 18 is in the pinned wheel too, but Windows may block its unsigned executables: only when asked for, and then
# a server that is blocked or missing is an error, never a skip. Supabase is expected to run 17, which is not here at all.
ASKED_18 = os.environ.get("SCRIBE_TEST_PG18", "").strip() not in ("", "0")
MAJORS = ["16", "18"] if ASKED_18 else ["16"]
_servers: dict[str, "Server"] = {}


class Server:
    temporary = False  # whether scribe_app may make temporary tables

    def __init__(self, major: str):
        self.cluster = localpg.temporary(major)
        atexit.register(localpg.discard, self.cluster)
        self.owner_password, self.app_password, self.compiler_password, self.eraser_password, self.exam_password = (secrets.token_hex(12) for _ in range(5))
        self._n = count()
        with psycopg.connect(self.admin_url(), autocommit=True) as c:  # so that a log that is kept says when
            c.execute("alter system set log_line_prefix = '%m [%p] %d '")
            c.execute("select pg_reload_conf()")
        self.create_empty("template_scribe")
        migrate.upgrade(self.owner_url("template_scribe"))

    def connect(self, db: str = "postgres", **kw) -> psycopg.Connection:
        """As the superuser. Not tried again when it fails: the server's log is kept instead (the test says where)."""
        try:
            return psycopg.connect(self.admin_url(db), autocommit=True, connect_timeout=30, **kw)
        except psycopg.OperationalError as e:
            kept = Path(tempfile.gettempdir()) / f"scribe-pg-failed-{self.cluster.port}.log"
            shutil.copy(self.cluster.data.parent / "postgres.log", kept)
            e.add_note(f"The server's log was kept at {kept}. If the computer slept during the run, that is enough to cause this.")
            raise

    def admin_url(self, db: str = "postgres") -> str:
        return self.cluster.url(db)

    def owner_url(self, db: str) -> str:
        return self.cluster.url(db, "scribe_owner", self.owner_password)

    def app_url(self, db: str) -> str:
        return self.cluster.url(db, "scribe_app", self.app_password)

    def compiler_url(self, db: str) -> str:
        return self.cluster.url(db, "scribe_compiler", self.compiler_password)

    def eraser_url(self, db: str) -> str:
        return self.cluster.url(db, "scribe_eraser", self.eraser_password)

    def exam_url(self, db: str) -> str:
        return self.cluster.url(db, "scribe_exam", self.exam_password)

    def create_empty(self, db: str) -> None:
        bootstrap.bootstrap(self.admin_url(), self.owner_url(db), self.app_url(db), self.compiler_url(db), self.eraser_url(db), self.exam_url(db))

    def clone(self, template: str = "template_scribe") -> str:
        name = f"t{next(self._n)}"
        with self.connect() as c:
            c.execute(sql.SQL("create database {} template {} owner scribe_owner").format(
                sql.Identifier(name), sql.Identifier(template)))
        with self.connect(name) as c:
            bootstrap.database_grants(c)  # a copy does not take the grants of the database itself
        return name

    def drop(self, db: str) -> None:
        with self.connect() as c:
            c.execute(sql.SQL("drop database if exists {} with (force)").format(sql.Identifier(db)))


def missing(major: str) -> None:
    if major == "18":
        raise RuntimeError("PostgreSQL 18 was asked for (SCRIBE_TEST_PG18) and is not installed")
    pytest.skip(f"PostgreSQL {major} is not installed (pip install -r requirements.txt): RLS was NOT tested on it")


def not_tested() -> list[str]:
    """What a run says about itself, whatever the options."""
    out = [] if localpg.find_bin("16") else ["PostgreSQL 16 is not installed: row security was NOT tested."]
    if not ASKED_18:
        out.append("PostgreSQL 18 was NOT tested (SCRIBE_TEST_PG18=1 asks for it).")
    return [*out, "PostgreSQL 17 and Supabase were NOT tested: the Supabase-like tests are a simulation on this machine."]


def server(major: str) -> Server:
    if not localpg.find_bin(major):
        missing(major)
    if major not in _servers:
        _servers[major] = Server(major)
    return _servers[major]


class Db:
    """One database. admin (a superuser) sees the truth; app is the role that requests run as."""

    def __init__(self, srv: Server, name: str):
        self.srv, self.name = srv, name
        self.app_url, self.owner_url, self.admin_url, self.compiler_url = srv.app_url(name), srv.owner_url(name), srv.admin_url(name), srv.compiler_url(name)
        self.eraser_url, self.exam_url = srv.eraser_url(name), srv.exam_url(name)
        self._admin: psycopg.Connection | None = None  # kept: on Windows a connection costs more than most tests

    def admin(self, *statements: str) -> list[tuple]:
        if self._admin is None or self._admin.closed:
            self._admin = self.srv.connect(self.name, prepare_threshold=None)
        c, rows = self._admin, []
        try:
            for s in statements:
                cur = c.execute(s)
                rows = cur.fetchall() if cur.description else []
        finally:
            c.rollback()
            c.execute("discard all")
        return rows

    def drop(self) -> None:
        if self._admin is not None:
            self._admin.close()
        self.srv.drop(self.name)
