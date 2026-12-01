"""The five roles and the database, on a PostgreSQL on this machine only. A superuser runs it; running it again is harmless.

scribe_owner runs the migrations and owns the tables. scribe_app serves the requests, and scribe_compiler writes what the compiler made
(verdicts and the like); scribe_eraser closes an account and deletes its rows; scribe_exam serves exams. These four own nothing, belong to no role, and cannot
get around row security. None is a superuser. Without a URL of their own the last three are made too (the migrations need them), and cannot sign in.

    SCRIBE_DB_ADMIN_URL=postgresql://postgres:...@127.0.0.1/postgres python -m app.api_v1.bootstrap
"""
from __future__ import annotations

import os
import sys

import psycopg
from psycopg import sql
from sqlalchemy.engine import make_url

from .settings import Settings, SettingsError, is_local

OWNER, APP, COMPILER, ERASER, EXAM = "scribe_owner", "scribe_app", "scribe_compiler", "scribe_eraser", "scribe_exam"


def bootstrap(admin_url: str, owner_url: str, app_url: str, compiler_url: str | None = None, eraser_url: str | None = None, exam_url: str | None = None) -> None:
    if not all(is_local(u) for u in (admin_url, owner_url, app_url, compiler_url, eraser_url, exam_url) if u):
        raise ValueError("bootstrap only works on this machine")
    owner, app = make_url(owner_url), make_url(app_url)
    if (owner.username, app.username) != (OWNER, APP) or owner.database != app.database or not owner.password or not app.password:
        raise ValueError(f"the URLs must name {OWNER} and {APP}, with passwords, and one database")
    compiler, eraser, exam = (make_url(u) if u else None for u in (compiler_url, eraser_url, exam_url))
    for u, name in ((compiler, COMPILER), (eraser, ERASER), (exam, EXAM)):
        if u and (u.username != name or u.database != app.database or not u.password):
            raise ValueError(f"the URL of {name} must name it, with a password, and the same database")
    with psycopg.connect(admin_url, autocommit=True) as c:
        for name, pw in ((OWNER, owner.password), (APP, app.password), (COMPILER, compiler and compiler.password), (ERASER, eraser and eraser.password),
                         (EXAM, exam and exam.password)):
            made = not c.execute("select 1 from pg_roles where rolname = %s", (name,)).fetchone()
            if made:
                c.execute(sql.SQL("create role {}").format(sql.Identifier(name)))
            c.execute(sql.SQL("alter role {} nosuperuser nobypassrls nocreaterole nocreatedb noreplication noinherit").format(sql.Identifier(name)))
            if pw:
                c.execute(sql.SQL("alter role {} login password {}").format(sql.Identifier(name), sql.Literal(pw)))
        if not c.execute("select 1 from pg_database where datname = %s", (owner.database,)).fetchone():
            c.execute(sql.SQL("create database {} owner {}").format(sql.Identifier(owner.database), sql.Identifier(OWNER)))
    with psycopg.connect(make_url(admin_url).set(database=owner.database).render_as_string(hide_password=False), autocommit=True) as c:
        database_grants(c)


def database_grants(c: psycopg.Connection) -> None:
    name = sql.Identifier(c.info.dbname)
    c.execute(sql.SQL("revoke all on database {} from public").format(name))  # no temporary tables either
    c.execute(sql.SQL("grant connect on database {} to {}, {}, {}, {}").format(name, *(sql.Identifier(r) for r in (APP, COMPILER, ERASER, EXAM))))
    c.execute("revoke all on schema public from public")


def main() -> int:
    admin = os.environ.get("SCRIBE_DB_ADMIN_URL")
    try:
        s = Settings.load()
    except SettingsError as e:
        print(e)
        return 1
    if not (admin and s.migration_url and s.database_url):
        print("Set SCRIBE_DB_ADMIN_URL, SCRIBE_MIGRATION_DATABASE_URL and SCRIBE_DATABASE_URL.")
        return 1
    bootstrap(admin, s.migration_url, s.database_url, s.compiler_url, s.eraser_url, s.exam_url)
    return 0


if __name__ == "__main__":
    sys.exit(main())
