"""Alembic up, down and up again on a real PostgreSQL, by the owner role, and the models against the result."""
from __future__ import annotations

import pytest
import psycopg
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine

from app.api_v1 import bootstrap, migrate, rls
from app.api_v1.db import sqlalchemy_url
from app.api_v1.models import SCHEMA, Base
from tests import pg

USER, OTHER = "a0000000-0000-4000-8000-00000000000a", "b0000000-0000-4000-8000-00000000000b"
OBJECTS = """
select 'table ' || relname || coalesce(relacl::text, '') || relrowsecurity || relforcerowsecurity from pg_class where relnamespace = 'scribe'::regnamespace and relkind = 'r'
union all select 'column ' || attrelid::regclass || attname || format_type(atttypid, atttypmod) || attnotnull || coalesce(pg_get_expr(adbin, adrelid), '')
  from pg_attribute left join pg_attrdef on adrelid = attrelid and adnum = attnum where attrelid in (select oid from pg_class where relnamespace = 'scribe'::regnamespace and relkind = 'r')
    and attnum > 0 and not attisdropped
union all select 'constraint ' || conname || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'scribe'::regnamespace
union all select 'policy ' || tablename || policyname || permissive || roles::text || cmd || coalesce(qual, '') || coalesce(with_check, '') from pg_policies where schemaname = 'scribe'
union all select 'function ' || pg_get_functiondef(oid) || coalesce(proacl::text, '') from pg_proc where pronamespace = 'scribe'::regnamespace
union all select 'trigger ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
union all select 'schema ' || nspacl::text from pg_namespace where nspname = 'scribe'
order by 1"""


@pytest.fixture
def empty(pg_server):
    pg_server.create_empty("mig")
    it = pg.Db(pg_server, "mig")
    yield it
    it.drop()


def test_up_down_up(empty):
    migrate.upgrade(empty.owner_url)
    first = empty.admin(OBJECTS)
    assert len(first) > 30
    migrate.downgrade(empty.owner_url, "base")
    left = {r[0] for r in empty.admin("select relname from pg_class where relnamespace = 'scribe'::regnamespace")}
    assert left <= {"alembic_version", "alembic_version_pkc"}
    assert empty.admin("select count(*) from pg_proc where pronamespace = 'scribe'::regnamespace") == [(0,)]
    assert empty.admin("select count(*) from scribe.alembic_version") == [(0,)]
    migrate.upgrade(empty.owner_url)
    assert empty.admin(OBJECTS) == first
    migrate.upgrade(empty.owner_url)  # nothing to do
    assert empty.admin(OBJECTS) == first


def test_each_step_down_and_up_again(empty):
    migrate.upgrade(empty.owner_url)
    for rev in migrate.revisions():
        migrate.downgrade(empty.owner_url, "-1")
        migrate.upgrade(empty.owner_url, rev)
        with psycopg.connect(empty.admin_url) as c:
            assert rls.gaps(c) == []
        migrate.downgrade(empty.owner_url, "-1")
    migrate.upgrade(empty.owner_url)


def test_documents_come_and_go_without_touching_the_accounts(empty):
    migrate.upgrade(empty.owner_url, "0001")
    empty.admin(f"insert into scribe.users (id, display_name) values ('{USER}', 'Ann')", f"insert into scribe.user_preferences (user_id, density) values ('{USER}', 'compact')")
    look = "select u.*, p.* from scribe.users u join scribe.user_preferences p on p.user_id = u.id"
    before, objects = empty.admin(look), empty.admin(OBJECTS)
    migrate.upgrade(empty.owner_url)
    empty.admin(f"insert into scribe.documents (user_id, title, subject) values ('{USER}', 'x', 'physics')")
    assert empty.admin(look) == before
    migrate.downgrade(empty.owner_url, "0001")
    assert empty.admin(look) == before and empty.admin(OBJECTS) == objects
    migrate.upgrade(empty.owner_url)
    assert empty.admin(look) == before and empty.admin("select count(*) from scribe.documents") == [(0,)]


def test_an_account_that_is_erased_takes_its_documents_along(db):
    db.admin(*(f"insert into scribe.users (id) values ('{u}')" for u in (USER, OTHER)),
             *(x for u in (USER, OTHER) for x in (f"insert into scribe.documents (id, user_id, title, subject) values ('{USER}', '{u}', 'x', 'music')",
                                                   f"insert into scribe.document_words (user_id, document_id, text) values ('{u}', '{USER}', 'x')",
                                                   f"insert into scribe.objects (user_id, document_id, kind, payload, position) values ('{u}', '{USER}', 'label', '{{}}', 1)",
                                                   f"insert into scribe.versions (user_id, document_id, action) values ('{u}', '{USER}', 'created')")))
    db.admin(f"delete from scribe.users where id = '{USER}'")
    for t in ("documents", "document_words", "objects", "versions"):
        assert db.admin(f"select user_id::text from scribe.{t}") == [(OTHER,)], t


def test_the_models_are_what_the_migrations_make(db):
    engine = create_engine(sqlalchemy_url(db.owner_url))
    with engine.connect() as c:
        ctx = MigrationContext.configure(c, opts={"include_schemas": True, "version_table_schema": SCHEMA,
                                                  "include_name": lambda name, kind, _: kind != "schema" or name == SCHEMA, "compare_type": True})
        assert compare_metadata(ctx, Base.metadata) == []
    engine.dispose()


def test_migrations_run_as_the_owner_and_the_app_role_cannot_run_them(empty):
    with pytest.raises(Exception) as e:
        migrate.upgrade(empty.app_url)
    assert "permission denied" in str(e.value).lower() or "scribe_app" in str(e.value)
    migrate.upgrade(empty.owner_url)
    assert empty.admin("select distinct relowner::regrole::text from pg_class where relnamespace = 'scribe'::regnamespace") == [("scribe_owner",)]


@pytest.mark.parametrize("make,undo", [("alter role scribe_app bypassrls", "alter role scribe_app nobypassrls"),
                                       ("alter role scribe_app superuser", "alter role scribe_app nosuperuser"),
                                       ("grant scribe_owner to scribe_app", "revoke scribe_owner from scribe_app")])
def test_migrations_stop_on_an_unsafe_app_role(empty, make, undo):
    empty.admin(make)
    try:
        with pytest.raises(Exception, match="scribe_app"):
            migrate.upgrade(empty.owner_url)
        assert empty.admin("select count(*) from pg_class where relnamespace in (select oid from pg_namespace where nspname = 'scribe') and relkind = 'r' "
                           "and relname <> 'alembic_version'") == [(0,)]
    finally:
        empty.admin(undo)


def test_the_version_table_is_not_in_public(db):
    assert db.admin("select count(*) from pg_class where relnamespace = 'public'::regnamespace") == [(0,)]


def test_the_database_refuses_bad_values_whatever_the_api_does(db):
    db.admin("insert into scribe.users (id) values ('a0000000-0000-4000-8000-00000000000a')", "insert into scribe.user_preferences (user_id) select id from scribe.users")
    for sql in ("display_name = ''", "display_name = repeat('x', 101)"):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.admin(f"update scribe.users set {sql}")
    for sql in ("appearance = 'blue'", "density = 'x'", "speech_rate = 2", "speech_rate = 'NaN'", "input_language = 'fr'", "output_language = ''", "interface_language = 'EN'"):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.admin(f"update scribe.user_preferences set {sql}")


def test_bootstrap_is_repeatable_and_local_only(empty):
    bootstrap.bootstrap(empty.srv.admin_url(), empty.owner_url, empty.app_url)
    with pytest.raises(ValueError):
        bootstrap.bootstrap("postgresql://postgres:x@db.example/postgres", empty.owner_url, empty.app_url)
    with pytest.raises(ValueError):
        bootstrap.bootstrap(empty.srv.admin_url(), empty.app_url, empty.owner_url)  # roles the wrong way round
