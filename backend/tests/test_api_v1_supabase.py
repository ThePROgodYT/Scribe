"""The setup for Supabase, on a SIMULATION of its roles and defaults (supabase_like.py, pooler.py). Nothing here ran on Supabase."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api_v1 import migrate, rls
from app.api_v1.db import Database, sqlalchemy_url
from app.api_v1.errors import ApiError
from app.api_v1.jwks import JwksUnavailable
from app.api_v1.routes import Api
from app.api_v1.settings import Settings, SettingsError, role_of
from app.main import app
from devtools import hosted_check, localpg, scram
from tests import pg, supabase_like, tokens_kit
from tests.pooler import REF, Pooler, make_ca, server_context
from tests.exam_attacks import EXAM_ATTACKS, SHUT_ATTACKS
from tests.rls_attacks import A, ATTACKS, B, COMPILER_ATTACKS, ERASER_ATTACKS, Lab, TABLES
from tests.test_api_v1_migrations import OBJECTS
from tests.test_api_v1_exams_rls import attack_with, seed as exam_rows
from tests.test_api_v1_rls import direct, over_http, seed
from tests.tokens_kit import ISSUER, bearer, settings

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module", params=pg.MAJORS, ids=[f"simulation_pg{m}" for m in pg.MAJORS])
def sim(request) -> supabase_like.Simulation:
    return supabase_like.server(request.param)


@pytest.fixture
def db(sim):
    """A migrated database on the simulation. db.admin is its real superuser, supabase_admin, which the owner of a project does not have."""
    it = pg.Db(sim, sim.clone())
    yield it
    it.drop()


@pytest.fixture
def bare(sim):
    """A new project: the roles of the simulation, nothing of SCRIBE in the database (the roles exist already: they are the server's)."""
    sim.bare("bare")
    it = pg.Db(sim, "bare")
    yield it
    it.drop()


@pytest.fixture
def alone():
    """A simulation of its own, where the two roles do not exist yet."""
    if not localpg.find_bin("16"):
        pg.missing("16")
    it = supabase_like.Simulation("16")
    it.bare("project")
    yield it
    localpg.discard(it.cluster)


# --- the setup script ------------------------------------------------------------------------------------

def test_setup_migrate_run_again_and_undo(alone):
    db = "project"
    first = alone.set_up(db)
    assert first == [("scribe_owner", True, False, False, False, False, False, False, True, False), ("scribe_app", True, False, False, False, False, False, False, True, False)]
    with pytest.raises(psycopg.OperationalError):  # no password, no sign-in
        psycopg.connect(alone.app_url(db))
    alone.set_passwords(db)
    assert alone.set_up(db) == first  # harmless, and the passwords stay
    migrate.upgrade(alone.owner_url(db))
    assert alone.set_up(db) == first
    with psycopg.connect(alone.app_url(db)) as c:
        assert rls.gaps(c) == []
        assert c.execute("select current_user::text, session_user::text").fetchone() == ("scribe_app", "scribe_app")
    migrate.downgrade(alone.owner_url(db), "base")
    migrate.upgrade(alone.owner_url(db))
    compiler = [("scribe_compiler", True, False, False, False, False, False, False)]
    assert alone.set_up_compiler(db) == compiler
    with psycopg.connect(alone.compiler_url(db)) as c:
        assert c.execute("select current_user::text, session_user::text").fetchone() == ("scribe_compiler", "scribe_compiler")
    others = "select nspname::text, nspacl::text from pg_namespace where nspname <> 'scribe' and nspname not like 'pg_%' order by 1"
    with alone.connect(db) as c:
        before = c.execute(others).fetchall(), c.execute("select datacl::text from pg_database where datname = 'project'").fetchall()
    assert alone.undo_compiler(db) == [(0,)]
    with alone.connect(db) as c:
        assert c.execute("select count(*) from pg_policies where 'scribe_compiler' = any(roles)").fetchone() == (0,)
    assert alone.as_postgres(db, supabase_like.UNDO.read_text(encoding="utf-8")) == [(0,)]
    with alone.connect(db) as c:
        assert c.execute("select to_regnamespace('scribe')::text").fetchone() == (None,)
        assert c.execute(others).fetchall() == before[0]
        assert "scribe" not in str(c.execute("select datacl::text from pg_database where datname = 'project'").fetchall())
        assert c.execute("select count(*) from auth.users").fetchone() == (1,)
    assert alone.as_postgres(db, supabase_like.UNDO.read_text(encoding="utf-8")) == [(0,)]  # nothing left to undo
    assert alone.set_up(db) == first


def test_setup_changes_nothing_of_supabase(alone):
    look = ("select nspname::text, nspacl::text from pg_namespace order by 1", "select datacl::text from pg_database where datname = 'template1'",
            "select defaclrole::regrole::text, defaclacl::text from pg_default_acl order by 1, 2", "select oid::regclass::text, relacl::text from pg_class where relnamespace in "
            "(select oid from pg_namespace where nspname in ('auth', 'storage', 'extensions', 'public', 'realtime', 'graphql')) order by 1",
            "select r.rolname::text, m.member::regrole::text from pg_auth_members m join pg_roles r on r.oid = m.roleid where r.rolname not like 'scribe%' order by 1, 2",
            "select rolname::text, rolsuper, rolbypassrls, rolinherit, rolconfig::text from pg_roles where rolname not like 'scribe%' order by 1")

    def seen():
        with alone.connect("project") as c:
            return [c.execute(q).fetchall() for q in look]
    before = seen()
    alone.set_up("project")
    alone.set_passwords("project")
    assert seen() == before
    migrate.upgrade(alone.owner_url("project"))
    now = seen()
    assert [x for x in now[0] if x[0] != "scribe"] == before[0] and now[1:] == before[1:]
    with alone.connect("project") as c:  # PUBLIC keeps what it had in the database: to connect and to make temporary tables
        acl = c.execute("select datacl::text from pg_database where datname = 'project'").fetchone()[0]
    assert "=Tc/postgres" in acl.strip("{}").split(",")


@pytest.mark.parametrize("make", [
    "alter role scribe_app bypassrls", "alter role scribe_owner superuser", "alter role scribe_app replication", "grant service_role to scribe_app",
    "grant scribe_owner to scribe_app", "grant scribe_app to anon", "grant scribe_owner to authenticated", "grant pg_read_all_data to scribe_owner",
    "grant create on database project to public", "create schema scribe", "alter default privileges for role scribe_owner grant all on tables to anon",
])
def test_setup_refuses_what_it_cannot_make_safe(alone_once, make):
    with alone_once.connect("project") as c:
        c.execute(make)
        try:
            roles = "select rolname::text, rolsuper, rolbypassrls, rolreplication from pg_roles order by 1"
            before = c.execute(roles).fetchall()
            with pytest.raises(psycopg.errors.RaiseException, match="nothing was changed"):
                alone_once.set_up("project")
            assert c.execute(roles).fetchall() == before
        finally:
            for undo in ("alter role scribe_app nosuperuser nobypassrls noreplication", "alter role scribe_owner nosuperuser nobypassrls noreplication",
                         "revoke service_role, scribe_owner from scribe_app", "revoke scribe_app from anon", "revoke scribe_owner from authenticated",
                         "revoke pg_read_all_data from scribe_owner", "revoke create on database project from public", "drop schema if exists scribe",
                         "alter default privileges for role scribe_owner revoke all on tables from anon"):
                c.execute(undo)
    alone_once.set_up("project")


@pytest.fixture(scope="module")
def alone_once():
    if not localpg.find_bin("16"):
        pg.missing("16")
    it = supabase_like.Simulation("16")
    it.bare("project")
    it.set_up("project")
    yield it
    localpg.discard(it.cluster)


def test_setup_tightens_what_it_can(alone_once):
    with alone_once.connect("project") as c:
        c.execute("alter role scribe_app createdb createrole inherit nologin")
    assert alone_once.set_up("project")[1] == ("scribe_app", True, False, False, False, False, False, False, True, False)


@pytest.mark.parametrize("make,undo", [
    ("alter role scribe_compiler bypassrls", "alter role scribe_compiler nobypassrls"), ("grant service_role to scribe_compiler", "revoke service_role from scribe_compiler"),
    ("grant scribe_compiler to scribe_app", "revoke scribe_compiler from scribe_app"), ("grant scribe_compiler to anon", "revoke scribe_compiler from anon"),
    ("grant create on database project to scribe_compiler", "revoke create on database project from scribe_compiler"),
])
def test_the_setup_of_the_compiler_refuses_what_it_cannot_make_safe(alone_once, make, undo):
    with alone_once.connect("project") as c:
        c.execute(make)
        try:
            with pytest.raises(psycopg.errors.RaiseException, match="nothing was changed"):
                alone_once.set_up_compiler("project")
        finally:
            c.execute(undo)
        c.execute("alter role scribe_compiler createdb inherit nologin")
    assert alone_once.set_up_compiler("project") == [("scribe_compiler", True, False, False, False, False, False, False)]


@pytest.mark.parametrize("attack", COMPILER_ATTACKS, ids=lambda f: f.__name__)
@pytest.mark.parametrize("path", ["direct", "pooler"])
def test_the_compiler_role_on_the_simulation(db, pooler, attack, path):
    seed(db, False)
    url = db.compiler_url if path == "direct" else pooler().url("scribe_compiler", db.srv.compiler_password, db.name)
    d = Database(url, pool_size=1, role="scribe_compiler")
    try:
        attack(Lab(db.admin, direct(d), False, temporary=True))
    finally:
        d.close()


@pytest.mark.parametrize("attack", ERASER_ATTACKS, ids=lambda f: f.__name__)
@pytest.mark.parametrize("path", ["direct", "pooler"])
def test_the_eraser_role_on_the_simulation(db, pooler, attack, path):
    seed(db, False)
    url = db.eraser_url if path == "direct" else pooler().url("scribe_eraser", db.srv.eraser_password, db.name)
    d = Database(url, pool_size=1, role="scribe_eraser")
    try:
        attack(Lab(db.admin, direct(d), False, temporary=True))
    finally:
        d.close()


@pytest.mark.parametrize("attack", EXAM_ATTACKS, ids=lambda f: f.__name__)
def test_the_exam_role_on_the_simulation(db, pooler, attack):
    exam_rows(db)
    attack_with(db, "scribe_exam", attack, url=pooler().url("scribe_exam", db.srv.exam_password, db.name))


@pytest.mark.parametrize("role,attack", [(r, a) for r, all_ in SHUT_ATTACKS.items() for a in all_], ids=lambda x: getattr(x, "__name__", x))
def test_practice_is_shut_in_an_exam_on_the_simulation(db, pooler, role, attack):
    exam_rows(db)
    attack_with(db, role, attack, url=pooler().url(role, getattr(db.srv, f"{role.removeprefix('scribe_')}_password"), db.name))


@pytest.mark.parametrize("make,undo", [
    ("alter role scribe_exam bypassrls", "alter role scribe_exam nobypassrls"), ("grant service_role to scribe_exam", "revoke service_role from scribe_exam"),
    ("grant scribe_exam to scribe_app", "revoke scribe_exam from scribe_app"),
    ("grant create on database project to scribe_exam", "revoke create on database project from scribe_exam"),
])
def test_the_setup_of_the_exam_role_refuses_what_it_cannot_make_safe(alone_once, make, undo):
    with alone_once.connect("project") as c:
        c.execute(make)
        try:
            with pytest.raises(psycopg.errors.RaiseException, match="nothing was changed"):
                alone_once.set_up_exam("project")
        finally:
            c.execute(undo)
        c.execute("alter role scribe_exam createdb inherit nologin")
    assert alone_once.set_up_exam("project") == [("scribe_exam", True, False, False, False, False, False, False)]


def test_without_the_setup_of_the_exam_role_the_migration_stops_and_says_so(alone):
    alone.as_postgres("project", supabase_like.ROLES.read_text(encoding="utf-8"))
    alone.as_postgres("project", supabase_like.COMPILER.read_text(encoding="utf-8"))
    with pytest.raises(psycopg.errors.RaiseException, match="003_scribe_eraser.sql first"):
        alone.set_up_exam("project")
    alone.as_postgres("project", supabase_like.ERASER.read_text(encoding="utf-8"))
    alone.as_postgres("project", scram.alter_role("scribe_owner", alone.owner_password))
    with pytest.raises(Exception, match="004_scribe_exam.sql"):
        migrate.upgrade(alone.owner_url("project"))
    migrate.upgrade(alone.owner_url("project"), "0004")
    with alone.connect("project") as c:
        assert rls.gaps(c) == []
    alone.set_up_exam("project")
    migrate.upgrade(alone.owner_url("project"))
    with alone.connect("project") as c:
        assert rls.gaps(c) == []


@pytest.mark.parametrize("make,undo", [
    ("alter role scribe_eraser bypassrls", "alter role scribe_eraser nobypassrls"), ("grant service_role to scribe_eraser", "revoke service_role from scribe_eraser"),
    ("grant scribe_eraser to scribe_app", "revoke scribe_eraser from scribe_app"),
    ("grant create on database project to scribe_eraser", "revoke create on database project from scribe_eraser"),
])
def test_the_setup_of_the_eraser_refuses_what_it_cannot_make_safe(alone_once, make, undo):
    with alone_once.connect("project") as c:
        c.execute(make)
        try:
            with pytest.raises(psycopg.errors.RaiseException, match="nothing was changed"):
                alone_once.set_up_eraser("project")
        finally:
            c.execute(undo)
        c.execute("alter role scribe_eraser createdb inherit nologin")
    assert alone_once.set_up_eraser("project") == [("scribe_eraser", True, False, False, False, False, False, False)]


def test_without_the_setup_of_the_eraser_the_migration_stops_and_says_so(alone):
    alone.as_postgres("project", supabase_like.ROLES.read_text(encoding="utf-8"))
    with pytest.raises(psycopg.errors.RaiseException, match="002_scribe_compiler.sql first"):
        alone.set_up_eraser("project")
    alone.as_postgres("project", supabase_like.COMPILER.read_text(encoding="utf-8"))
    alone.as_postgres("project", scram.alter_role("scribe_owner", alone.owner_password))
    with pytest.raises(Exception, match="003_scribe_eraser.sql"):
        migrate.upgrade(alone.owner_url("project"))
    migrate.upgrade(alone.owner_url("project"), "0003")  # what was there before is not held up
    with alone.connect("project") as c:
        assert rls.gaps(c) == []
    alone.set_up_eraser("project")
    migrate.upgrade(alone.owner_url("project"))
    with alone.connect("project") as c:
        assert rls.gaps(c) == []


def test_without_the_setup_of_the_compiler_the_migration_stops_and_says_so(alone):
    alone.as_postgres("project", supabase_like.ROLES.read_text(encoding="utf-8"))
    alone.as_postgres("project", scram.alter_role("scribe_owner", alone.owner_password))
    with pytest.raises(Exception, match="002_scribe_compiler.sql"):
        migrate.upgrade(alone.owner_url("project"))
    migrate.upgrade(alone.owner_url("project"), "0002")  # what was there before is not held up
    with alone.connect("project") as c:
        assert rls.gaps(c) == []
    alone.set_up_compiler("project")
    migrate.upgrade(alone.owner_url("project"))
    with alone.connect("project") as c:
        assert rls.gaps(c) == []


def test_the_scripts_hold_no_password_and_revoke_nothing():
    for f in (supabase_like.EXAM, supabase_like.EXAM_UNDO, supabase_like.ERASER, supabase_like.ERASER_UNDO, supabase_like.COMPILER, supabase_like.COMPILER_UNDO, supabase_like.ROLES, supabase_like.UNDO):
        code = "\n".join(x for x in f.read_text(encoding="utf-8").splitlines() if not x.lstrip().startswith("--")).lower()
        assert "password" not in code and "revoke" not in code and "from public" not in code
    assert f.parent.name == "setup" and not list((BACKEND.parent / "supabase" / "migrations").glob("*scribe_roles*"))


def test_the_bootstrap_for_this_machine_is_never_what_sets_up_supabase():
    for f in (BACKEND / "devtools" / "hosted_check.py", BACKEND / "devtools" / "scram.py"):
        assert "bootstrap" not in f.read_text(encoding="utf-8")


def test_the_password_statements(db, sim, capsys, monkeypatch, tmp_path):
    with sim.connect(db.name) as c:  # the same thing that PostgreSQL itself makes of a password
        c.execute("alter role scribe_app password 'abcdefghijklmnop0123'")
        stored = c.execute("select rolpassword from pg_authid where rolname = 'scribe_app'").fetchone()[0]
        import base64
        assert scram.verifier("abcdefghijklmnop0123", base64.b64decode(stored.split("$")[1].split(":")[1])) == stored
    sim.set_passwords(db.name)
    with psycopg.connect(db.app_url):
        pass
    for bad in ("short", "with space 12345678", "quote'12345678901", "unicodeé1234567890"):
        with pytest.raises(ValueError):
            scram.verifier(bad)
    with pytest.raises(ValueError):
        scram.alter_role("postgres", "abcdefghijklmnop0123")
    monkeypatch.setattr(scram, "SAVED", tmp_path / "x" / "hosted-passwords")
    assert scram.main() == 0
    out, kept = capsys.readouterr().out, scram.SAVED.read_text(encoding="ascii")
    passwords = [line.split(":", 2)[2].split("@")[0] for line in kept.splitlines() if line.startswith("SCRIBE")]
    monkeypatch.setattr(sys, "argv", ["scram", "compiler"])
    assert scram.compiler() == 0 and scram.compiler() == 1
    third = scram.SAVED.with_name("hosted-password-compiler").read_text(encoding="ascii").split("scribe_compiler.PROJECT_REF:")[1].split("@")[0]
    said = capsys.readouterr().out
    assert len(third) == 48 and third not in said and said.count("alter role scribe_compiler password 'SCRAM-SHA-256$") == 1
    assert scram.compiler("scribe_eraser") == 0 and "SCRIBE_ERASER_DATABASE_URL=postgresql://scribe_eraser." in scram.SAVED.with_name("hosted-password-eraser").read_text(encoding="ascii")
    assert capsys.readouterr().out.count("alter role scribe_eraser password 'SCRAM-SHA-256$") == 1
    assert len(set(passwords)) == 2 and all(len(p) == 48 and p not in out for p in passwords) and out.count("alter role scribe_") == 2
    assert scram.main() == 1 and scram.SAVED.read_text(encoding="ascii") == kept


# --- the same protection under those conditions --------------------------------------------------------

def test_the_simulation_is_what_it_says(db, sim):
    assert db.admin("select current_user::text") == [("supabase_admin",)]
    assert db.admin("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = 'postgres'") == [(False, True, True, True)]
    assert db.admin("select has_database_privilege('scribe_app', current_database(), 'TEMP'), has_schema_privilege('scribe_app', 'public', 'USAGE'), "
                    "has_schema_privilege('scribe_app', 'public', 'CREATE'), has_table_privilege('scribe_app', 'extensions.open_to_all', 'SELECT')") == [(True, True, False, True)]


def test_no_gap_and_ready(db):
    for url in (db.app_url, db.owner_url, db.admin_url, db.srv.postgres_url(db.name)):
        with psycopg.connect(url) as c:
            assert rls.gaps(c) == []
    app.state.api_v1 = Api(settings(database_url=db.app_url))
    try:
        c = TestClient(app)
        assert c.get("/api/v1/ready").status_code == 200
        assert c.get("/api/v1/me", headers=bearer(A)).json()["id"] == A
        assert c.patch("/api/v1/me", headers=bearer(A), json={"base_version": 1, "display_name": "Ann"}).status_code == 200
        assert c.get("/api/v1/me", headers=bearer(B)).json()["display_name"] is None
    finally:
        app.state.api_v1.close()
        app.state.api_v1 = None


def test_migrations_make_the_same_objects_as_locally(db, pg_server):
    local = pg.Db(pg_server, pg_server.clone())
    try:
        assert db.admin(OBJECTS.replace("where not tgisinternal", "where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'scribe'::regnamespace)")) \
            == local.admin(OBJECTS)
    finally:
        local.drop()


def test_migrations_down_and_up(bare):
    bare.srv.set_up("bare")
    for _ in range(2):
        migrate.upgrade(bare.owner_url)
        with psycopg.connect(bare.app_url) as c:
            assert rls.gaps(c) == []
        migrate.downgrade(bare.owner_url, "base")
    with pytest.raises(Exception, match="permission denied"):
        migrate.upgrade(bare.app_url)
    with pytest.raises(Exception, match="could get around"):
        bare.admin("grant service_role to scribe_app")
        try:
            migrate.upgrade(bare.owner_url)
        finally:
            bare.admin("revoke service_role from scribe_app")


@pytest.mark.parametrize("opened", [False, True], ids=["as_migrated", "only_policies"])
@pytest.mark.parametrize("path", ["direct", "http"])
@pytest.mark.parametrize("attack", ATTACKS, ids=lambda f: f.__name__)
def test_attack_fails_on_the_simulation(db, attack, path, opened):
    seed(db, opened)
    if path == "direct":
        d = Database(db.app_url, pool_size=1)
        run, close = direct(d), d.close
    else:
        run, api = over_http(db)
        close = api.close
    try:
        attack(Lab(db.admin, run, opened, temporary=db.srv.temporary))
    finally:
        close()


@pytest.mark.parametrize("name", ["read_others", "read_by_side_door", "update_others", "insert_as_other", "search_path_tricks", "leaky_function", "own_objects"])
def test_the_attacks_bite_with_temporary_objects(db, name):
    seed(db, False)
    db.admin("alter table scribe.probe disable row level security", "alter table scribe.users disable row level security")
    d = Database(db.app_url, pool_size=1)
    try:
        with pytest.raises(AssertionError):
            next(a for a in ATTACKS if a.__name__ == name)(Lab(db.admin, direct(d), False, temporary=True))
    finally:
        d.close()


# --- Supabase's API roles ----------------------------------------------------------------------------------

API_ROLES = ["anon", "authenticated", "service_role"]


@pytest.mark.parametrize("role", [*API_ROLES, None])
def test_the_api_roles_reach_nothing(db, role):
    seed(db, False)
    with psycopg.connect(db.srv.authenticator_url(db.name), autocommit=True) as c:
        if role:
            c.execute(f"set role {role}")
        c.execute(f"select set_config('scribe.user_id', '{B}', false)")
        for t, (owner, col, value, *_) in TABLES.items():
            for q in (f"select * from {t}", f"select count(*) from {t}", f"update {t} set {col} = {value}", f"delete from {t}",
                      f"insert into {t} ({owner}) values ('{B}')", f"truncate {t}", f"copy {t} to stdout", f"select * from {t} tablesample system (100)"):
                with pytest.raises(psycopg.errors.InsufficientPrivilege):
                    c.execute(q)
        for q in ("select scribe.current_user_id()", "select * from scribe.alembic_version", "create table scribe.x (id int)", "create function scribe.f() returns int language sql as 'select 1'",
                  "set role scribe_app", "set role scribe_owner", "set session authorization scribe_app", "alter table scribe.users disable row level security",
                  "grant usage on schema scribe to anon", "drop schema scribe cascade", "alter role scribe_app password 'x'"):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                c.execute(q)
    assert db.admin("select count(*) from scribe.probe") == [(5,)]


@pytest.mark.parametrize("role,sees", [("anon", 0), ("authenticated", 0), ("service_role", 5)])
def test_even_a_mistaken_grant_shows_anon_nothing_and_is_reported(db, role, sees):
    """If the owner exposes the schema as Supabase's documentation describes: row security still holds, except for BYPASSRLS."""
    seed(db, False)
    db.admin(f"grant usage on schema scribe to {role}", f"grant all on all tables in schema scribe to {role}", f"grant execute on all functions in schema scribe to {role}")
    with psycopg.connect(db.srv.authenticator_url(db.name)) as c:
        c.execute(f"set role {role}")
        c.execute(f"select set_config('scribe.user_id', '{B}', true)")
        assert c.execute("select count(*) from scribe.probe").fetchone() == (sees,)
    with psycopg.connect(db.app_url) as c:
        found = rls.gaps(c)
    assert {f"schema scribe: {role} was granted something", f"scribe.users: {role} was granted something",
            f"function scribe.current_user_id: {role} was granted something"} <= set(found)


@pytest.mark.parametrize("sql,word", [
    ("grant select on scribe.users to anon", "scribe.users: anon"), ("grant select (id) on scribe.users to authenticated", "scribe.users: authenticated"),
    ("grant usage on schema scribe to public", "schema scribe: PUBLIC"), ("grant execute on function scribe.current_user_id() to public", "function scribe.current_user_id: PUBLIC"),
    ("create function scribe.g() returns int language sql as 'select 1'", "function scribe.g: PUBLIC"),
    ("grant usage on schema extensions to public", "extensions.open_to_all: scribe_app can use"),
    ("grant select on auth.users to scribe_app", "auth.users: scribe_app can use"), ("grant select (id) on auth.users to scribe_app", "auth.users: scribe_app can use"),
    ("create table public.p (x int); grant select on public.p to public", "public.p: scribe_app can use"),
])
def test_what_is_opened_is_reported(db, sql, word):
    db.admin(sql)
    with psycopg.connect(db.app_url) as c:
        assert any(g.startswith(word) for g in rls.gaps(c)), rls.gaps(c)


def test_a_migration_is_safe_from_default_privileges_of_other_roles(bare):
    """Supabase sets them for postgres and supabase_admin, in public. Tables here are made by scribe_owner."""
    bare.srv.set_up("bare")
    for r in ("postgres", "supabase_admin"):  # even without a schema, which is wider than what Supabase does
        bare.admin(f"alter default privileges for role {r} grant all on tables to anon, authenticated, service_role",
                   f"alter default privileges for role {r} grant usage on schemas to anon, authenticated, service_role")
    migrate.upgrade(bare.owner_url)
    with psycopg.connect(bare.app_url) as c:
        assert rls.gaps(c) == []


def test_default_privileges_of_the_owner_role_are_caught(bare):
    bare.srv.set_up("bare")
    bare.admin("alter default privileges for role scribe_owner grant all on tables to anon")
    migrate.upgrade(bare.owner_url)
    with psycopg.connect(bare.app_url) as c:
        assert "scribe.users: anon was granted something" in rls.gaps(c)


def test_what_stays_open_is_what_the_readme_says(db):
    """Not a wish: the differences from a database made by bootstrap.py, so that the documentation cannot drift."""
    with psycopg.connect(db.app_url, autocommit=True) as c:
        c.execute("create temp table mine (x int)")  # PUBLIC's default, which is not ours to revoke
        assert c.execute("select public.anyone()").fetchone()  # a function of the owner that PUBLIC may execute
        for closed in ("select * from auth.users", "select * from storage.objects", "select * from realtime.messages", "select auth.uid()",
                       "select * from extensions.open_to_all", "select * from extensions.pg_stat_statements", "create table public.x (id int)"):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                c.execute(closed)
    seed(db, False)
    with psycopg.connect(db.srv.postgres_url(db.name)) as c:  # the project's owner reads everything: BYPASSRLS and pg_read_all_data
        assert c.execute("select count(*) from scribe.probe").fetchone() == (5,)
    with psycopg.connect(db.srv.cluster.url(db.name, "supabase_read_only_user", db.srv.other_password)) as c:
        assert c.execute("select count(*) from scribe.probe").fetchone() == (5,)
    assert "PUBLIC" in (BACKEND / "README.md").read_text(encoding="utf-8")


# --- the pooler --------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def ca(tmp_path_factory):
    where = tmp_path_factory.mktemp("ca with space")
    path, key, cert = make_ca(where)
    return path, server_context(where, key, cert), make_ca(where, "other")[0]


@pytest.fixture
def pooler(db, ca):
    made = []

    def go(**kw) -> Pooler:
        made.append(Pooler(db.srv.cluster.port, **kw))
        return made[-1]
    yield go
    for p in made:
        p.close()


def q(path) -> str:
    return str(path).replace("\\", "/")


def test_pooler_names_and_verified_tls(db, ca, pooler):
    path, ctx, _ = ca
    p = pooler(tls=ctx)
    tail = f"?sslmode=verify-full&sslrootcert={q(path)}"
    app_url, owner_url = (p.url(r, pw, db.name, tail, "localhost") for r, pw in (("scribe_app", db.srv.app_password), ("scribe_owner", db.srv.owner_password)))
    assert sqlalchemy_url(app_url).username == f"scribe_app.{REF}" and role_of(app_url) == "scribe_app"
    migrate.downgrade(owner_url, "base")
    migrate.upgrade(owner_url)
    seed(db, False)
    d = Database(app_url, pool_size=1)
    try:
        with d.user_session(UUID(A)) as s:
            assert s.execute(text("select current_user::text, session_user::text")).one() == ("scribe_app", "scribe_app")
            assert [r[0] for r in s.execute(text("select id from scribe.users"))] == [UUID(A)]
            assert s.connection().connection.driver_connection.info.parameter_status("server_version")
            assert s.connection().connection.driver_connection.pgconn.ssl_in_use
    finally:
        d.close()
    app.state.api_v1 = Api(settings(database_url=app_url))
    try:
        assert TestClient(app).get("/api/v1/ready").status_code == 200
    finally:
        app.state.api_v1.close()
        app.state.api_v1 = None
    d = Database(owner_url, pool_size=1)  # the owner is refused behind the pooler too
    with pytest.raises(ApiError) as e:
        with d.user_session(UUID(A)):
            pass
    assert e.value.extra.get("reason") == "database_role"
    d.close()


@pytest.mark.parametrize("host,which,mode,good", [
    ("localhost", "right", "verify-full", True), ("localhost", "backslashes", "verify-full", True), ("localhost", "space+plus", "verify-full", True),
    ("localhost", "relative", "verify-full", True), ("127.0.0.1", "right", "verify-ca", True),
    ("127.0.0.1", "right", "verify-full", False),  # the certificate is for another name
    ("localhost", "other", "verify-full", False), ("localhost", "other", "verify-ca", False), ("localhost", "missing", "verify-full", False),
])
def test_the_server_is_verified_and_nothing_is_said_about_where(db, ca, pooler, tmp_path, monkeypatch, caplog, capsys, host, which, mode, good):
    right, ctx, other = ca
    odd = tmp_path / "my certs + more"
    odd.mkdir()
    shutil.copy(right, odd / "prod-ca-2021.crt")
    monkeypatch.chdir(tmp_path)
    path = {"right": q(right), "backslashes": str(right), "space+plus": q(odd / "prod-ca-2021.crt").replace("+", "%2B"), "relative": "my certs %2B more/prod-ca-2021.crt",
            "other": q(other), "missing": q(tmp_path / "hunter2.crt")}[which]
    p = pooler(tls=ctx)
    d = Database(p.url("scribe_app", db.srv.app_password, db.name, f"?sslmode={mode}&sslrootcert={path}", host), pool_size=1)
    try:
        if good:
            with d.user_session(UUID(A)) as s:
                assert s.execute(text("select 1")).scalar() == 1
        else:
            with pytest.raises(ApiError) as e:
                with d.user_session(UUID(A)):
                    pass
            assert e.value.code == "database_unavailable" and db.srv.app_password not in str(e.value.body()) + caplog.text
            assert not any(x in str(e.value.body()) + caplog.text for x in ("hunter2", "localhost", "127.0.0.1", REF, ".crt"))
    finally:
        d.close()
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", p.url("scribe_owner", db.srv.owner_password, db.name, f"?sslmode={mode}&sslrootcert={path}", host))
    assert migrate.main(["upgrade"]) == (0 if good else 1)
    said = "".join(capsys.readouterr())
    assert not any(x in said for x in (db.srv.owner_password, "hunter2", "localhost", "127.0.0.1", REF, ".crt"))


def test_migration_errors_say_what_without_values(db, monkeypatch, capsys):
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", db.srv.cluster.url(db.name, "scribe_owner", "hunter2hunter2"))
    assert migrate.main(["upgrade"]) == 1
    out = "".join(capsys.readouterr())
    assert "No connection" in out and "hunter2" not in out and "127.0.0.1" not in out
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", db.owner_url)
    assert migrate.main(["downgrade", "base"]) == 0
    db.admin("grant service_role to scribe_app")
    try:
        assert migrate.main(["upgrade"]) == 1
    finally:
        db.admin("revoke service_role from scribe_app")
    assert "could get around row security" in capsys.readouterr().out
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", db.app_url)
    assert migrate.main(["upgrade"]) == 1
    assert "SQLSTATE 42501" in capsys.readouterr().out


BASE = "postgresql://scribe_app.ref:hunter2@aws-0-eu-west-1.pooler.supabase.com"


@pytest.mark.parametrize("url", [
    f"{BASE}:6543/postgres?sslmode=verify-full", f"{BASE}/postgres?sslmode=verify-full&port=6543", "postgresql://scribe_app:hunter2@db.ref.supabase.co:6543/postgres?sslmode=verify-full",
    "postgresql://scribe_app:hunter2@x/postgres?sslmode=verify-full&host=db.example:6543", "postgresql://scribe_app:hunter2@x/postgres?sslmode=verify-full&host=a:5432&host=b:6543",
    f"{BASE}:5432/postgres?sslmode=verify-full&port=5432,6543", f"{BASE}:5432/postgres?sslmode=verify-full&service=hunter2",
    "postgresql://scribe_app:hunter2@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",  # no project ref
    f"{BASE}:5432/postgres?sslmode=verify-full&sslrootcert=C:/hunter2/none.crt", f"{BASE}:5432/postgres?sslmode=verify-full&sslrootcert=C:/Windows",
    f"{BASE}:5432/postgres?sslmode=require",
])
@pytest.mark.parametrize("name", ["SCRIBE_DATABASE_URL", "SCRIBE_MIGRATION_DATABASE_URL"])
def test_unsafe_hosted_urls_are_refused_without_quoting_them(url, name):
    with pytest.raises(SettingsError) as e:
        Settings.load({name: url}, None)
    said = str(e.value)
    assert name in said and not any(x in said for x in ("hunter2", "supabase.com", "eu-west", "scribe_app.ref"))


def test_hosted_urls_that_are_good(ca):
    path = q(ca[0])
    for url in (f"{BASE}:5432/postgres?sslmode=verify-full&sslrootcert={path}", f"{BASE}/postgres?sslmode=verify-full",
                "postgresql://scribe_app:x@db.ref.supabase.co:5432/postgres?sslmode=verify-full"):
        assert Settings.load({"SCRIBE_DATABASE_URL": url}, None).database_url == url
    with pytest.raises(SettingsError, match="6543"):  # libpq would take the port from there
        Settings.load({"SCRIBE_DATABASE_URL": f"{BASE}/postgres?sslmode=verify-full", "PGPORT": "6543"}, None)
    with pytest.raises(SettingsError, match="another role"):  # one role, two spellings
        Settings.load({"SCRIBE_DATABASE_URL": f"{BASE}:5432/postgres?sslmode=verify-full",
                       "SCRIBE_MIGRATION_DATABASE_URL": "postgresql://scribe_app:x@db.ref.supabase.co:5432/postgres?sslmode=verify-full"}, None)
    not_pem = Path(ca[0]).with_name("not.crt")
    not_pem.write_bytes(b"\x30\x82binary")
    with pytest.raises(SettingsError, match="sslrootcert"):
        Settings.load({"SCRIBE_DATABASE_URL": f"{BASE}:5432/postgres?sslmode=verify-full&sslrootcert={q(not_pem)}"}, None)


def test_why_transaction_mode_is_refused(db, pooler):
    """A setting left on a server connection reaches another client before any DISCARD ALL; not in session mode."""
    seen = {}
    for mode in ("session", "transaction"):
        p = pooler(mode=mode)
        with psycopg.connect(p.url("scribe_app", db.srv.app_password, db.name)) as a, psycopg.connect(p.url("scribe_app", db.srv.app_password, db.name)) as b:
            a.execute("select set_config('scribe.user_id', %s, false)", (B,))
            a.commit()
            seen[mode] = [b.execute("select current_setting('scribe.user_id', true)").fetchone()[0] for _ in range(2)]
    assert B in seen["transaction"] and set(seen["session"]) <= {None, ""}


def test_a_connection_that_another_client_used_is_cleaned_before_use(db, pooler):
    seed(db, False)
    p = pooler(mode="session")  # without any reset between clients
    url = p.url("scribe_app", db.srv.app_password, db.name)
    with psycopg.connect(url, autocommit=True) as c:
        c.execute("select set_config('scribe.user_id', %s, false)", (B,))
        c.execute("set row_security = off")
        c.execute("create temp table left_here (x int)")
    with psycopg.connect(url, autocommit=True) as c:
        assert p.reused and c.execute("select current_setting('scribe.user_id', true)").fetchone() == (B,)  # so it can happen
    d = Database(url, pool_size=1)
    try:
        with d.engine.connect() as c:
            assert c.execute(text("select current_setting('scribe.user_id', true)")).scalar() in (None, "")
            assert c.execute(text("select count(*) from scribe.users")).scalar() == 0
            assert c.execute(text("select to_regclass('pg_temp.left_here')::text")).scalar() is None
        with d.anonymous() as s:
            assert s.execute(text("select count(*) from scribe.users")).scalar() == 0
        with d.user_session(UUID(A)) as s:
            s.connection().exec_driver_sql("commit")  # the identity ends here, and B's does not come back
            assert s.execute(text("select count(*) from scribe.users")).scalar() == 0
            s.connection().exec_driver_sql("begin")
    finally:
        d.close()


@pytest.mark.parametrize("attack", ATTACKS, ids=lambda f: f.__name__)
def test_attack_fails_through_the_session_pooler(db, pooler, ca, attack):
    p = pooler(tls=ca[1])
    seed(db, False)
    d = Database(p.url("scribe_app", db.srv.app_password, db.name, f"?sslmode=verify-full&sslrootcert={q(ca[0])}", "localhost"), pool_size=1)
    try:
        attack(Lab(db.admin, direct(d), False, temporary=True))
    finally:
        d.close()


# --- the checks for the owner (never run on a hosted database by these tests) ------------------------------

def hosted(db, pooler=None, tail="", host="127.0.0.1", compiler=False, **kw):
    if pooler:
        urls = [pooler.url(r, pw, db.name, tail, host) for r, pw in (("scribe_app", db.srv.app_password), ("scribe_owner", db.srv.owner_password))]
    else:
        urls = [db.app_url, db.owner_url]
    said: list[str] = []
    s = Settings(database_url=urls[0], migration_url=urls[1], compiler_url=db.compiler_url if compiler else None,
                 eraser_url=db.eraser_url if compiler else None, exam_url=db.exam_url if compiler else None, jwt_issuer=ISSUER, jwks_url="https://project.example/jwks")
    good = hosted_check.Check(s, said.append, **kw).run()
    out = "\n".join(said)
    secrets = [db.srv.app_password, db.srv.owner_password, *urls, "postgresql", "localhost", "127.0.0.1", REF, str(db.srv.cluster.port), "example.org", kw.get("token") or "//"]
    assert not any(x in out for x in secrets), out
    return good, out


EVERYTHING = ("select count(*) from scribe.users", "select count(*) from scribe.user_preferences",
              "select count(*) from pg_class where relnamespace = 'scribe'::regnamespace and relkind = 'r' and relrowsecurity and relforcerowsecurity",
              "select count(*) from pg_class where relnamespace = 'scribe'::regnamespace and relkind = 'r'")


def untouched(db):
    assert [db.admin(x)[0][0] for x in EVERYTHING] == [0, 0, 26, 27]
    with psycopg.connect(db.app_url) as c:
        assert rls.gaps(c) == []


def test_hosted_checks_pass_on_the_simulation(db):
    good, out = hosted(db, compiler=True)
    assert good, out
    assert out.count("ok    attack ") == len(ATTACKS) + len(COMPILER_ATTACKS) + len(ERASER_ATTACKS) and "the service accepts scribe_compiler" in out
    assert "the service accepts scribe_eraser" in out and "the service accepts scribe_exam" in out
    assert "scribe_exam shows nothing of an exam to a user who has no part in it" in out and "what is tried on exams elsewhere was NOT tried here" in out
    assert "FAIL" not in out and "NOT a test of Supabase" in out
    assert "no user id reaches another request" in out and "row security does not hold these roles of the host: " in out and "no real token was checked" in out
    assert "temporary tables" in out and "public.anyone" in out
    untouched(db)


def test_hosted_checks_through_tls_and_a_pooler_that_resets_nothing(db, pooler, ca):
    good, out = hosted(db, pooler(tls=ca[1]), f"?sslmode=verify-full&sslrootcert={q(ca[0])}", "localhost")
    assert good, out
    assert "the pooler hands a server connection on" in out and "scribe_compiler was NOT checked" in out
    untouched(db)


def test_hosted_checks_with_a_pooler_that_resets(db, pooler):
    good, out = hosted(db, pooler(reset=True))
    assert good and "the pooler hands a server connection on" not in out, out


def test_hosted_checks_see_a_transaction_pooler_on_any_port(db, pooler):
    good, out = hosted(db, pooler(mode="transaction"))
    assert not good and "FAIL  every connection has a server connection of its own" in out and "attack" not in out
    untouched(db)


def test_hosted_checks_refuse_a_database_with_rows_and_touch_none(db):
    db.admin(f"insert into scribe.users (id, display_name) values ('{uuid4()}', 'a real person')")
    before = db.admin("select *, xmin::text from scribe.users")
    good, out = hosted(db)
    assert not good and "holds rows" in out and "attack" not in out and "a real person" not in out
    assert db.admin("select *, xmin::text from scribe.users") == before


@pytest.mark.parametrize("make,word", [
    ("alter table scribe.users disable row level security", "FAIL  the catalog shows no gap"), ("alter table scribe.user_preferences no force row level security", "FAIL  the catalog"),
    ("alter role scribe_app createdb", "FAIL  neither role is a superuser"), ("alter role scribe_app bypassrls", "FAIL  the service refuses"),
    ("grant scribe_owner to scribe_app", "FAIL  neither role is a member"), ("grant scribe_app to anon", "FAIL  nobody but postgres"),
    ("grant usage on schema scribe to anon", "FAIL  the catalog shows"), ("update scribe.alembic_version set version_num = '0'", "FAIL  the migrations are"),
    ("alter publication supabase_realtime add table scribe.users", "FAIL  no publication"), ("alter table scribe.users owner to postgres", "FAIL  every table"),
    ("drop table scribe.alembic_version", "FAIL  the migrations were not run"),
])
def test_hosted_checks_fail_on_a_broken_database_before_writing(db, make, word):
    db.admin(make)
    try:
        good, out = hosted(db)
    finally:
        db.admin("alter role scribe_app nocreatedb nobypassrls", "revoke scribe_owner from scribe_app", "revoke scribe_app from anon")
    assert not good and word in out and "attack" not in out, out
    assert db.admin("select count(*) from scribe.users") == [(0,)]


@pytest.mark.parametrize("make,attack", [
    ("alter policy owner_select on scribe.users using (scribe.current_user_id() is not null)", "read_others"),
    ("alter policy owner_update on scribe.users using (true or id = scribe.current_user_id()) with check (true or id = scribe.current_user_id()); "
     "alter policy owner_select on scribe.users using (true or id = scribe.current_user_id())", "update_others"),
    ("create or replace function scribe.current_user_id() returns uuid language sql stable as $$ select id from scribe.users limit 1 $$", "read_others"),
])
def test_hosted_attacks_bite_where_the_catalog_looks_right(db, make, attack):
    db.admin(*make.split("; "))
    good, out = hosted(db)
    assert not good and f"FAIL  attack {attack}" in out, out
    assert db.admin("select count(*) from scribe.users") == [(0,)] and db.admin("select count(*) from pg_class where relname like 'hosted_check%'") == [(0,)]


def test_hosted_checks_clean_up_after_a_crash(db, monkeypatch):
    def crash(*_):
        raise KeyboardInterrupt
    monkeypatch.setattr(hosted_check.Check, "_leaks", crash)
    with pytest.raises(KeyboardInterrupt):
        hosted(db)
    untouched(db)


def test_hosted_checks_say_what_is_left_when_they_cannot_clean_up(db, monkeypatch):
    real = hosted_check.Owner.write

    def write(self, *statements):
        if statements[0].startswith("drop table"):
            raise psycopg.OperationalError("secret-host.example")
        real(self, *statements)
    monkeypatch.setattr(hosted_check.Owner, "write", write)
    monkeypatch.setattr(hosted_check.attacks, "ATTACKS", [])
    good, out = hosted(db)
    assert not good and "could not remove" in out and "scribe.hosted_check_" in out and "secret-host" not in out
    assert db.admin("select count(*) from pg_class c where relname like 'hosted_check%' and relkind = 'r' and not (relrowsecurity and relforcerowsecurity)") == [(0,)]


def test_hosted_checks_refuse_a_table_that_no_attack_covers(db):
    with psycopg.connect(db.owner_url, autocommit=True) as c:
        c.execute("create table scribe.newer (id uuid primary key, user_id uuid)")
        for s in rls.owned_table("newer", "user_id"):
            c.execute(s)
    good, out = hosted(db)
    assert not good and "FAIL  the attack list does not cover every table" in out and "newer" in out and "attack read" not in out
    assert db.admin("select count(*) from scribe.users") == [(0,)]


def test_hosted_checks_refuse_documents_that_are_there(db):
    """Rows behind a user of any table stop it; the users table is not the only one looked at."""
    db.admin(f"insert into scribe.users (id) values ('{A}')", f"insert into scribe.documents (user_id, title, subject) values ('{A}', 'a real document', 'physics')",
             "set session_replication_role = replica", "delete from scribe.users")
    good, out = hosted(db)
    assert not good and "holds rows" in out and "(documents)" in out and "a real document" not in out
    assert db.admin("select count(*) from scribe.documents") == [(1,)]


def test_hosted_checks_with_one_token(db, monkeypatch):
    monkeypatch.setattr(hosted_check.attacks, "ATTACKS", [])
    keys = lambda _: json.dumps(tokens_kit.JWKS).encode()  # noqa: E731
    good, out = hosted(db, token=tokens_kit.es(), jwks_fetch=keys)
    assert good and "ok    a token is accepted, through the JWKS" in out and "ok    the same token with another signature is refused" in out, out
    for token in (tokens_kit.es(exp=1), tokens_kit.hs(), tokens_kit.es(iss="https://elsewhere.example"), "x.y.z"):  # hs: a shared secret is not the JWKS
        good, out = hosted(db, token=token, jwks_fetch=keys)
        assert not good and "FAIL  the token is not accepted" in out

    def down(_):
        raise JwksUnavailable("secret-host.example")
    good, out = hosted(db, token=tokens_kit.es(), jwks_fetch=down)
    assert not good and "cannot be fetched" in out
    untouched(db)


def test_hosted_checks_cannot_connect(db):
    said: list[str] = []
    s = Settings(database_url=db.app_url.replace(db.srv.app_password, "hunter2"), migration_url=db.owner_url)
    assert not hosted_check.Check(s, said.append).run()
    assert "scribe_app cannot connect (OperationalError" in "\n".join(said) and "hunter2" not in "\n".join(said)
    said.clear()
    assert not hosted_check.Check(Settings(), said.append).run()


def command(**env) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("SCRIBE_", "SUPABASE_"))}
    return subprocess.run([sys.executable, *(["-O"] if env.pop("O", None) else []), "-m", "devtools.hosted_check"], cwd=BACKEND, env={**clean, "SCRIBE_ENV_FILE": "", **env},
                          capture_output=True, text=True, timeout=120)


def test_hosted_checks_are_off_unless_asked_for(db):
    urls = {"SCRIBE_DATABASE_URL": db.app_url, "SCRIBE_MIGRATION_DATABASE_URL": db.owner_url}
    for off in ({}, {"SCRIBE_HOSTED_CHECK": "0"}, {"SCRIBE_HOSTED_CHECK": ""}, {"SCRIBE_HOSTED_CHECK": "1", "O": "1"}):
        r = command(**urls, **off)
        assert r.returncode == 2 and "Nothing was done" in r.stdout
    r = command(SCRIBE_HOSTED_CHECK="1")
    assert r.returncode == 1 and "must both be set" in r.stdout
    r = command(SCRIBE_HOSTED_CHECK="1", SCRIBE_DATABASE_URL=f"{BASE}:6543/postgres?sslmode=verify-full")
    assert r.returncode == 1 and "6543" in r.stdout and "hunter2" not in r.stdout + r.stderr


def test_hosted_checks_as_a_command(db):
    r = command(SCRIBE_HOSTED_CHECK="1", SCRIBE_DATABASE_URL=db.app_url, SCRIBE_MIGRATION_DATABASE_URL=db.owner_url)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "Every check passed." in r.stdout and not any(x in r.stdout + r.stderr for x in (db.srv.app_password, db.srv.owner_password, "127.0.0.1"))
    untouched(db)
