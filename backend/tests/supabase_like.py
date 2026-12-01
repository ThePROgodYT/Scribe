"""A SIMULATION, on a local PostgreSQL, of what Supabase's published scripts say about roles and defaults. It is not Supabase.

From supabase/postgres (migrations/db, read 2026-11-30): the superuser is supabase_admin; `postgres` is not one, but has
CREATEROLE, CREATEDB, REPLICATION and BYPASSRLS and owns the database `postgres`; the API roles anon, authenticated and
service_role (BYPASSRLS) are reached through authenticator; what PUBLIC gets by default is left alone. The supautils
extension, the real event triggers and extensions, PostgREST, the auth service and Supavisor are not here.
"""
from __future__ import annotations

import atexit
import secrets
from itertools import count
from pathlib import Path

import psycopg
from psycopg import sql

from app.api_v1 import migrate
from devtools import localpg, scram
from tests import pg

SETUP = Path(__file__).resolve().parents[2] / "supabase" / "setup"
ROLES = SETUP / "001_scribe_roles.sql"
UNDO = SETUP / "001_scribe_roles_undo.sql"
COMPILER = SETUP / "002_scribe_compiler.sql"
COMPILER_UNDO = SETUP / "002_scribe_compiler_undo.sql"
ERASER = SETUP / "003_scribe_eraser.sql"
ERASER_UNDO = SETUP / "003_scribe_eraser_undo.sql"
EXAM = SETUP / "004_scribe_exam.sql"
EXAM_UNDO = SETUP / "004_scribe_exam_undo.sql"

CLUSTER = """
create role postgres nosuperuser createdb createrole login replication bypassrls password {pw};
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password {pw};
grant anon, authenticated, service_role to authenticator;
grant anon, authenticated, service_role, authenticator, pg_monitor, pg_read_all_data, pg_signal_backend to postgres with admin option;
create role supabase_read_only_user login bypassrls password {pw};
grant pg_read_all_data to supabase_read_only_user;
alter role postgres set search_path to "$user", public, extensions;
"""

# PUBLIC keeps what it has. The view granted to PUBLIC in a schema that PUBLIC cannot use is like extensions.pg_stat_statements.
DATABASE = """
create schema auth; create schema storage; create schema graphql; create schema graphql_public; create schema extensions; create schema realtime;
grant usage on schema auth, storage, extensions, graphql_public, public to anon, authenticated, service_role, postgres;
grant create on schema public, extensions to postgres;
create table auth.users (id uuid primary key, email text);
insert into auth.users values (gen_random_uuid(), 'secret@example.org');
create table storage.objects (id uuid primary key, name text);
create table realtime.messages (id uuid, topic text);
create view extensions.pg_stat_statements as select 'secret'::text as query;
grant select on extensions.pg_stat_statements to public;
create table extensions.open_to_all (x text);
insert into extensions.open_to_all values ('secret');
grant all on extensions.open_to_all to public;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create function public.anyone() returns text language sql security definer as $$ select 'made by the owner of the project'::text $$;
alter default privileges for role postgres in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on tables to postgres, anon, authenticated, service_role;
create publication supabase_realtime;
create function extensions.pgrst_ddl_watch() returns event_trigger language plpgsql as $$ begin notify pgrst, 'reload schema'; end $$;
create event trigger pgrst_ddl_watch on ddl_command_end execute function extensions.pgrst_ddl_watch();
"""


class Simulation(pg.Server):
    temporary = True

    def __init__(self, major: str):
        self.cluster = localpg.temporary(major, "supabase_admin")
        atexit.register(localpg.discard, self.cluster)
        self.owner_password, self.app_password, self.other_password, self.compiler_password, self.eraser_password, self.exam_password = (secrets.token_hex(12) for _ in range(6))
        self._n = count()
        with self.connect() as c:
            c.execute("alter system set log_line_prefix = '%m [%p] %d '")
            c.execute("select pg_reload_conf()")
            c.execute(sql.SQL(CLUSTER).format(pw=sql.Literal(self.other_password)))

    def postgres_url(self, db: str) -> str:
        return self.cluster.url(db, "postgres", self.other_password)

    def authenticator_url(self, db: str) -> str:
        return self.cluster.url(db, "authenticator", self.other_password)

    def bare(self, db: str) -> None:
        """A new project: nothing of SCRIBE in it."""
        with self.connect() as c:
            c.execute(sql.SQL("create database {} owner postgres").format(sql.Identifier(db)))
        with self.connect(db) as c:
            c.execute(DATABASE)

    def as_postgres(self, db: str, script: str) -> list:
        """As in the SQL editor: the whole text at once, as postgres. The rows of the last statement."""
        with psycopg.connect(self.postgres_url(db), autocommit=True) as c:
            cur = c.execute(script)
            while cur.nextset():
                pass
            return cur.fetchall() if cur.description else []

    def set_up(self, db: str) -> list:
        """The scripts, in their order. The rows of the first."""
        rows = self.as_postgres(db, ROLES.read_text(encoding="utf-8"))
        self.set_up_compiler(db)
        return rows

    def set_up_compiler(self, db: str) -> list:
        """002, and 003 after it, which the migrations need too. The rows of 002."""
        rows = self.as_postgres(db, COMPILER.read_text(encoding="utf-8"))
        self.set_up_eraser(db)
        return rows

    def set_up_eraser(self, db: str) -> list:
        """003, and 004 after it, which the migrations need too. The rows of 003."""
        rows = self.as_postgres(db, ERASER.read_text(encoding="utf-8"))
        self.set_up_exam(db)
        return rows

    def set_up_exam(self, db: str) -> list:
        return self.as_postgres(db, EXAM.read_text(encoding="utf-8"))

    def undo_compiler(self, db: str) -> list:
        self.as_postgres(db, EXAM_UNDO.read_text(encoding="utf-8"))
        self.as_postgres(db, ERASER_UNDO.read_text(encoding="utf-8"))
        return self.as_postgres(db, COMPILER_UNDO.read_text(encoding="utf-8"))

    def set_passwords(self, db: str) -> None:
        for role, pw in (("scribe_owner", self.owner_password), ("scribe_app", self.app_password), ("scribe_compiler", self.compiler_password), ("scribe_eraser", self.eraser_password),
                         ("scribe_exam", self.exam_password)):
            self.as_postgres(db, scram.alter_role(role, pw))

    def create_empty(self, db: str) -> None:
        self.bare(db)
        self.set_up(db)
        self.set_passwords(db)

    def clone(self, template: str = "template_scribe") -> str:
        name = f"s{next(self._n)}"
        with self.connect() as c:
            c.execute(sql.SQL("create database {} template {} owner postgres").format(sql.Identifier(name), sql.Identifier(template)))
        self.set_up(name)  # again, on what is there: a copy does not take the grants of the database itself
        return name


_made: dict[str, Simulation] = {}


def server(major: str) -> Simulation:
    if not localpg.find_bin(major):
        pg.missing(major)
    if major not in _made:
        it = Simulation(major)
        it.create_empty("template_scribe")
        migrate.upgrade(it.owner_url("template_scribe"))
        _made[major] = it
    return _made[major]
