"""Checks of a hosted database, for its owner to run. Off unless SCRIBE_HOSTED_CHECK=1.

    SCRIBE_HOSTED_CHECK=1 python -m devtools.hosted_check

It signs in as the roles of backend/.env, scribe_app and scribe_owner (and scribe_compiler, scribe_eraser and scribe_exam, when their URLs are there), and as nobody else: no superuser, no new database, no
service of the host. It refuses to run when any table of the schema scribe holds a row, or is not in the attack list. It makes three
random users, with documents of theirs in the real tables, and one table, scribe.hosted_check_<random>, protected like any other;
it removes them at the end. It prints no URL, password, token or
message of the database. Run it before anyone uses the service, and not beside a running one.

How the truth is read: FORCE ROW LEVEL SECURITY hides the rows from scribe_owner too. So it lifts FORCE in a transaction, reads,
and rolls back: no other connection ever sees the table without it. To write the three users it lifts and restores FORCE in
one transaction.

What of the attack list does not run here: the pass with every privilege granted and every trigger off (it would open the real
tables), the databases broken on purpose, and a killed or unreachable server (they need a superuser). The HTTP path is not run
either; the statements are the same. Attacks that a broken setup would let change roles, policies or the schema are rolled back.
With SCRIBE_HOSTED_TOKEN set, that one access token is checked against the JWKS, and is neither stored nor used for a call.
"""
from __future__ import annotations

import os
import re
import sys
import threading
from collections.abc import Callable
from typing import Any
from uuid import UUID, uuid4

import psycopg
from psycopg import sql as pgsql
from sqlalchemy import exc, text

from app.api_v1 import migrate, rls
from app.api_v1.db import Database, UnsafeRole, sqlalchemy_url
from app.api_v1.errors import ApiError
from app.api_v1.jwks import Jwks, JwksUnavailable
from app.api_v1.settings import Settings, SettingsError, is_local
from app.api_v1.tokens import TokenError, Verifier
from tests import rls_attacks as attacks

ROLLED_BACK = {"change_role", "alter_policies", "search_path_tricks", "leaky_function", "own_objects"}
LOCK = "set local lock_timeout = '10s'"
HINT = "check the host, port 5432, the user name (role.project_ref on the shared pooler), the password and sslrootcert"


class Stop(Exception):
    """Nothing more can be checked. The text is safe to print."""


def _why(e: BaseException) -> str:
    """What an error was, in words that quote nothing."""
    orig = getattr(e, "orig", None) or e
    return " ".join(x for x in (type(orig).__name__, getattr(orig, "sqlstate", None)) if x)


def _connect(url: str, **kw: Any) -> psycopg.Connection:
    u = sqlalchemy_url(url)
    _, args = u.get_dialect()().create_connect_args(u)  # as the service does: a URL made again would spell a space as +
    return psycopg.connect(**args, connect_timeout=15, prepare_threshold=None, **kw)


class Owner:
    """scribe_owner's connection: the truth, the test rows and the probe table."""

    def __init__(self, url: str):
        self._url, self._c = url, _connect(url)

    def close(self) -> None:
        self._c.close()

    def again(self) -> None:
        self._c.close()
        self._c = _connect(self._url)

    def ask(self, sql: str) -> list[tuple]:
        try:
            return self._c.execute(sql).fetchall()
        finally:
            self._c.rollback()

    def tables(self) -> list[str]:
        return [r[0] for r in self.ask("select relname::text from pg_catalog.pg_class where relnamespace = to_regnamespace('scribe') and relkind in ('r', 'p') "
                                       "and relname <> 'alembic_version' order by 1")]

    def _force(self, word: str, tables: list[str]) -> None:
        if tables:  # in one go: there may be an ocean in between
            self._c.execute(pgsql.SQL("; ").join(pgsql.SQL("alter table scribe.{} " + word + " force row level security").format(pgsql.Identifier(t)) for t in tables))

    def truth(self, sql: str) -> list[tuple]:
        tables = [t for t in self.tables() if re.search(rf"\b{t}\b", sql)]  # the others are not read
        try:
            self._c.execute(LOCK)
            self._force("no", tables)
            return self._c.execute(sql).fetchall()
        finally:
            self._c.rollback()

    def write(self, *statements: str) -> None:
        tables = self.tables()
        try:
            self._c.execute(LOCK)
            self._force("no", tables)
            for s in statements:
                self._c.execute(s)
            self._force("", self.tables_now())
            self._c.commit()
        except BaseException:
            self._c.rollback()
            raise

    def tables_now(self) -> list[str]:
        return [r[0] for r in self._c.execute("select relname::text from pg_catalog.pg_class where relnamespace = to_regnamespace('scribe') "
                                              "and relkind in ('r', 'p') and relname <> 'alembic_version'").fetchall()]

    def do(self, *statements: str) -> None:
        try:
            self._c.execute(LOCK)
            for s in statements:
                self._c.execute(s)
            self._c.commit()
        except BaseException:
            self._c.rollback()
            raise


class Names:
    """The attack list speaks of fixed users and of scribe.probe. Here they are random, so its words are changed on the way."""

    def __init__(self) -> None:
        self.users = {u: str(uuid4()) for u in (attacks.A, attacks.B, attacks.GHOST, attacks.DELETED)}
        self.table = f"hosted_check_{uuid4().hex[:12]}"

    def sql(self, s: str) -> str:
        for fixed, made in self.users.items():
            s = s.replace(fixed, made)
        return re.sub(r"\bprobe\b", self.table, s)

    def _back(self, v: Any) -> Any:
        if isinstance(v, (str, UUID)):
            s = str(v)
            for fixed, made in self.users.items():
                s = s.replace(made, fixed)
            return s
        return v

    def rows(self, rows: list) -> list[tuple]:
        return [tuple(self._back(v) for v in r) for r in rows]

    def made(self) -> str:
        return ", ".join(f"'{u}'" for u in self.users.values())


class Check:
    def __init__(self, settings: Settings, say: Callable[[str], None] = print, token: str | None = None,
                 jwks_fetch: Callable[[str], bytes] | None = None):
        self.s, self._say, self._token, self._fetch = settings, say, token, jwks_fetch
        self.failed = False
        self.names = Names()

    def report(self, good: bool, what: str, why: str = "") -> bool:
        self.failed |= not good
        self._say(f"{'ok  ' if good else 'FAIL'}  {what}{': ' + why if why else ''}")
        return good

    def note(self, what: str) -> None:
        self._say(f"note  {what}")

    def run(self) -> bool:
        try:
            self._run()
        except Stop as e:
            self.report(False, str(e))
        except (psycopg.Error, exc.SQLAlchemyError) as e:
            self.report(False, "stopped by the database", _why(e))
        self._say("Every check passed." if not self.failed else "NOT every check passed.")
        return not self.failed

    def _run(self) -> None:
        s = self.s
        if not s.database_url or not s.migration_url:
            raise Stop("SCRIBE_DATABASE_URL and SCRIBE_MIGRATION_DATABASE_URL must both be set")
        local = is_local(s.database_url) and is_local(s.migration_url)
        self.note("The database is on this machine: this is NOT a test of Supabase." if local else "The database is on another machine.")
        try:
            owner = Owner(s.migration_url)
        except psycopg.Error as e:
            raise Stop(f"scribe_owner cannot connect ({_why(e)}); {HINT}") from None
        try:
            app = _connect(s.database_url)
        except psycopg.Error as e:
            owner.close()
            raise Stop(f"scribe_app cannot connect ({_why(e)}); {HINT}") from None
        try:
            self._roles(owner, app)
            self._schema(owner, app)
            self._surroundings(app)
            app.close()
            session = self._pooling()
            if self.failed:
                raise Stop("the rest was not run, because of the above")
            if session:
                self._with_rows(owner)
        finally:
            app.close()
            owner.close()
        self._one_token()

    # --- what can be seen without writing ------------------------------------------------------------
    def _roles(self, owner: Owner, app: psycopg.Connection) -> None:
        version = app.execute("select current_setting('server_version')").fetchone()[0].split()[0]
        self.note(f"PostgreSQL {version}" if re.fullmatch(r"[\d.]+", version) else "PostgreSQL of an unknown version")
        for who, rows in (("scribe_app", app.execute("select current_user::text, session_user::text").fetchall()),
                          ("scribe_owner", owner.ask("select current_user::text, session_user::text"))):
            self.report(rows == [(who, who)], f"the connection is {who}, whatever name the pooler was given")
        bad = owner.ask("select rolname::text from pg_catalog.pg_roles where rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler', 'scribe_eraser', 'scribe_exam') and (rolsuper or rolbypassrls "
                        "or rolcreaterole or rolcreatedb or rolreplication or rolinherit or not rolcanlogin)")
        self.report(not bad, "neither role is a superuser, bypasses row security, replicates, inherits, or makes roles or databases")
        self.report(not owner.ask("select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid = m.member "
                                  "where r.rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler', 'scribe_eraser', 'scribe_exam')"), "neither role is a member of any role")
        members = owner.ask("select distinct u.rolname::text from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid = m.roleid "
                            "join pg_catalog.pg_roles u on u.oid = m.member where r.rolname in ('scribe_app', 'scribe_owner', 'scribe_compiler', 'scribe_eraser', 'scribe_exam') "
                            "and not u.rolsuper order by 1")
        self.report({m[0] for m in members} <= {"postgres"}, "nobody but postgres is a member of them", ", ".join(m[0] for m in members))
        app.rollback()
        d = Database(self.s.database_url, pool_size=1)
        try:
            d.check_role()
            self.report(True, "the service accepts scribe_app")
        except UnsafeRole:
            self.report(False, "the service refuses scribe_app as unsafe")
        finally:
            d.close()

        for role, url, off in ((rls.COMPILER, self.s.compiler_url, "the compiler is"), (rls.ERASER, self.s.eraser_url, "erasing an account is"), (rls.EXAM, self.s.exam_url, "exams are")):
            if not url:
                self.note(f"no {role.upper()}_DATABASE_URL: {role} was NOT checked beyond the catalog, and {off} off")
                continue
            d = Database(url, pool_size=1, role=role)
            try:
                d.check_role()
                self.report(True, f"the service accepts {role}, and it is no other role")
            except UnsafeRole:
                self.report(False, f"the service refuses {role} as unsafe, or it is another role")
            except (psycopg.Error, exc.SQLAlchemyError) as e:
                self.report(False, f"{role} cannot connect", _why(e))
            finally:
                d.close()

    def _exams(self, app: psycopg.Connection, tables: set[str]) -> None:
        """Their attack list needs rows that only a superuser can make, so it is not run here: only what can be seen without any."""
        seen = [t for t in sorted(tables) if app.execute("select 1 from information_schema.column_privileges where table_schema = 'scribe' and table_name = %s and grantee = 'scribe_app' "
                                                        "and (privilege_type <> 'SELECT' or table_name <> 'exam_locks')", (t,)).fetchone()]
        app.rollback()
        self.report(not seen, "scribe_app has no right on exams but to see its own user's lock", ", ".join(seen))
        self.note("what is tried on exams elsewhere was NOT tried here (only the catalog was read)")
        if not self.s.exam_url:
            return
        d = Database(self.s.exam_url, pool_size=1, role=rls.EXAM)
        try:
            with d.exam_session(uuid4()) as s:  # a user that nobody is
                shown = [t for t in sorted(tables) if s.connection().exec_driver_sql(f'select 1 from scribe."{t}" limit 1').first()]
            self.report(not shown, "scribe_exam shows nothing of an exam to a user who has no part in it", ", ".join(shown))
        except (ApiError, UnsafeRole):
            self.report(False, "scribe_exam cannot read exams as it should")
        finally:
            d.close()

    def _schema(self, owner: Owner, app: psycopg.Connection) -> None:
        if not owner.ask("select 1 where to_regclass('scribe.alembic_version') is not null"):
            raise Stop("the migrations were not run: python -m app.api_v1.migrate upgrade")
        self.report(owner.ask("select version_num from scribe.alembic_version") == [(migrate.head(),)], "the migrations are at their head")
        foreign = owner.ask("select relname::text from pg_catalog.pg_class where relnamespace = 'scribe'::regnamespace and relkind in ('r', 'p') "
                            "and pg_get_userbyid(relowner) <> 'scribe_owner'")
        self.report(not foreign, "every table of the schema belongs to scribe_owner")
        gaps = rls.gaps(app)
        app.rollback()
        self.report(not gaps, "the catalog shows no gap in row security", "; ".join(gaps))
        exams = {t for t in owner.tables() if t == "examiners" or t.startswith("exam_") or t == "exams"}
        uncovered = sorted(set(owner.tables()) - {t.partition(".")[2] for t in attacks.TABLES} - exams)
        self._exams(app, exams)
        if uncovered:
            raise Stop("the attack list does not cover every table of the schema (" + ", ".join(uncovered) + "), and nothing was written")
        if foreign:
            raise Stop("so whether the tables are empty cannot be known, and nothing was written")
        full = [t for t in owner.tables() if owner.truth(f'select 1 from scribe."{t}" limit 1')]
        if full:
            raise Stop("a table of the schema holds rows: this runs only on an empty one, and nothing was written (" + ", ".join(full) + ")")

    def _surroundings(self, app: psycopg.Connection) -> None:
        ask = lambda sql: [r[0] for r in app.execute(sql).fetchall()]  # noqa: E731
        published = ask("select pubname::text from pg_catalog.pg_publication_tables where schemaname = 'scribe'")
        self.report(not published, "no publication (Realtime, replication) covers the schema", ", ".join(published))
        if ask("select has_database_privilege(current_database(), 'TEMPORARY')")[0]:
            self.note("scribe_app may make temporary tables (PUBLIC's default). They are dropped when a request ends.")
        for s in ask("select nspname::text from pg_catalog.pg_namespace where has_schema_privilege(oid, 'CREATE') and not starts_with(nspname::text, 'pg_')"):
            self.note(f"scribe_app may make objects in the schema {s}")
        usable = ask("select nspname::text from pg_catalog.pg_namespace where has_schema_privilege(oid, 'USAGE') and nspname not in "
                     "('scribe', 'pg_catalog', 'information_schema') and not starts_with(nspname::text, 'pg_') order by 1")
        if usable:
            self.note("scribe_app may use the schemas " + ", ".join(usable))
        definers = ask("select n.nspname || '.' || p.proname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where p.prosecdef "
                       "and n.nspname <> 'pg_catalog' and has_schema_privilege(n.oid, 'USAGE') and has_function_privilege(p.oid, 'EXECUTE') order by 1")
        if definers:
            self.note(f"scribe_app may call {len(definers)} SECURITY DEFINER function(s) outside the schema: " + ", ".join(definers))
        over = ask("select rolname::text from pg_catalog.pg_roles where (rolsuper or rolbypassrls) and not starts_with(rolname::text, 'pg_') order by 1")
        self.note("row security does not hold these roles of the host: " + ", ".join(over))
        app.rollback()

    def _pooling(self) -> bool:
        """Whether a connection keeps its server connection while it is open. A transaction pooler does not."""
        mark, conns = uuid4().hex, [_connect(self.s.database_url) for _ in range(4)]
        try:
            conns[0].execute("select set_config('scribe.hosted_check', %s, false)", (mark,))
            conns[0].commit()
            pids, seen = [], []
            for c in (*conns, *conns):
                pid, value = c.execute("select pg_backend_pid(), current_setting('scribe.hosted_check', true)").fetchone()
                c.commit()
                pids.append(pid)
                seen.append(value)
        finally:
            for c in conns:
                c.close()
        good = len(set(pids)) == 4 and pids[:4] == pids[4:] and mark not in seen[1:4]
        return self.report(good, "every connection has a server connection of its own (not a transaction pooler)")

    # --- with rows of our own --------------------------------------------------------------------------
    def _with_rows(self, owner: Owner) -> None:
        n = self.names
        try:
            owner.do(n.sql("create table scribe.probe (id uuid primary key default gen_random_uuid(), user_id uuid not null, body text, "
                           "created_at timestamptz not null default now(), updated_at timestamptz not null default now(), "
                           "version integer not null default 1, deleted_at timestamptz)"),
                     *rls.owned_table(n.table, "user_id", select=True, insert="user_id, body", update="body, deleted_at", delete=True))
            for attack in attacks.ATTACKS:
                self._seed(owner)
                self._attack(owner, attack)
            for attack in attacks.COMPILER_ATTACKS if self.s.compiler_url else ():
                self._seed(owner)
                self._attack(owner, attack, self.s.compiler_url)
            for attack in attacks.ERASER_ATTACKS if self.s.eraser_url else ():
                self._seed(owner)
                self._attack(owner, attack, self.s.eraser_url)
            self._seed(owner)
            self._leaks()
        finally:
            self._clean(owner)

    def _seed(self, owner: Owner) -> None:
        n = self.names
        owner.write(f'delete from scribe."{n.table}"', f"delete from scribe.user_preferences where user_id in ({n.made()})",
                    f"delete from scribe.users where id in ({n.made()})", n.sql("; ".join(attacks.SEED)))

    def _attack(self, owner: Owner, attack: Callable[[attacks.Lab], None], url: str | None = None) -> None:
        n, d = self.names, Database(url or self.s.database_url, pool_size=1, pool_timeout=30, statement_timeout_ms=30_000)
        undo = attack.__name__ in ROLLED_BACK

        def run(user: str, *sql: str) -> list:
            try:
                with d.user_session(UUID(n.users[user])) as s:
                    out: list = []
                    try:
                        for q in sql:
                            r = s.connection().exec_driver_sql(n.sql(q))
                            out = [tuple(x) for x in r.fetchall()] if r.returns_rows else []
                    except exc.DBAPIError as e:
                        raise attacks.Refused(getattr(e.orig, "sqlstate", None) or "none") from None
                    if undo:
                        s.connection().exec_driver_sql("rollback")
                        s.connection().exec_driver_sql("begin")
            except ApiError as e:  # the connection or the end of the transaction failed
                raise attacks.Refused(e.code) from None
            return n.rows(out)

        def admin(*sql: str) -> list:
            return n.rows([r for q in sql for r in (owner.truth if re.search(r"\bfrom scribe\.", q) else owner.ask)(n.sql(q))])

        try:
            temporary = run(attacks.A, "select has_database_privilege(current_database(), 'TEMPORARY')")[0][0]
            attack(attacks.Lab(admin, run, opened=False, temporary=temporary))
            self.report(True, f"attack {attack.__name__} fails")
        except AssertionError as e:
            self.report(False, f"attack {attack.__name__} got through, or was refused in an unexpected way", str(e)[:200])
        except (attacks.Refused, attacks.Unusable) as e:
            self.report(False, f"attack {attack.__name__} was not answered", str(e)[:200])
        except (psycopg.Error, exc.SQLAlchemyError) as e:
            self.report(False, f"attack {attack.__name__} stopped", _why(e))
            owner.again()
        finally:
            d.close()

    def _leaks(self) -> None:
        mine = {u: self.names.users[u] for u in (attacks.A, attacks.B)}
        kept = 0
        for _ in range(5):  # what another client, or a crash, might leave on a server connection
            with _connect(self.s.database_url, autocommit=True) as c:
                kept += bool(c.execute("select current_setting('scribe.user_id', true)").fetchone()[0])
                c.execute("select set_config('scribe.user_id', %s, false)", (mine[attacks.B],))
        if kept:
            self.note("the pooler hands a server connection on with the session settings of its last client; the service clears them before use")
        wrong: list[str] = []
        d = Database(self.s.database_url, pool_size=3, pool_timeout=60)

        def bare() -> None:
            with d.engine.connect() as c:
                if c.execute(text("select current_setting('scribe.user_id', true)")).scalar() or c.execute(text("select count(*) from scribe.users")).scalar():
                    wrong.append("a connection without a user had one")

        def work(user: str) -> None:
            try:
                for i in range(10):
                    with d.user_session(UUID(user)) as s:
                        if [str(r[0]) for r in s.execute(text("select id from scribe.users"))] != [user]:
                            wrong.append("a user saw another's row, or not their own")
                    if i % 3 == 0:
                        bare()
            except (ApiError, psycopg.Error, exc.SQLAlchemyError) as e:
                wrong.append(_why(e))

        try:
            bare()
            threads = [threading.Thread(target=work, args=(u,)) for u in list(mine.values()) * 3]
            [t.start() for t in threads]
            [t.join() for t in threads]
            bare()
        finally:
            d.close()
        self.report(not wrong, "no user id reaches another request over pooled connections", "; ".join(sorted(set(wrong))))

    def _clean(self, owner: Owner) -> None:
        n = self.names
        statements = (f'drop table if exists scribe."{n.table}"', f"delete from scribe.users where id in ({n.made()})")
        for again in (True, False):
            try:
                if not again:
                    owner.again()
                owner.write(*statements)
                left = [t for t in owner.tables() if t == n.table or owner.truth(f'select 1 from scribe."{t}" limit 1')]
                self.report(not left, "everything that was made is removed, and nothing else is there", ", ".join(left))
                forced = owner.ask("select count(*) from pg_catalog.pg_class where relnamespace = 'scribe'::regnamespace and relkind in ('r', 'p') "
                                   "and relname <> 'alembic_version' and not (relrowsecurity and relforcerowsecurity)")
                self.report(forced == [(0,)], "row security is enabled and forced on every table")
                return
            except psycopg.Error as e:
                why = _why(e)
        self.report(False, "could not remove what was made", f"{why}. Remove it as scribe_owner: the table scribe.{n.table}, and the users {n.made()}")

    # --- the sign-in service ---------------------------------------------------------------------------
    def _one_token(self) -> None:
        if not self._token:
            self.note("no SCRIBE_HOSTED_TOKEN: no real token was checked")
            return
        if not self.s.jwks_url or not self.s.jwt_issuer:
            self.report(False, "a token was given, but SUPABASE_URL is not set")
            return
        keys = Jwks(self.s.jwks_url, fetch=self._fetch) if self._fetch else Jwks(self.s.jwks_url)
        v = Verifier(self.s.jwt_issuer, self.s.jwt_audience, jwks=keys)  # no shared secret: the JWKS or nothing
        try:
            v.verify(self._token)
        except TokenError as e:
            self.report(False, "the token is not accepted", e.reason)
            return
        except JwksUnavailable:
            self.report(False, "the keys of the sign-in service cannot be fetched")
            return
        self.report(True, "a token is accepted, through the JWKS")
        head, _, sig = self._token.rpartition(".")
        try:
            v.verify(f"{head}.{sig[:10]}{'A' if sig[10] != 'A' else 'B'}{sig[11:]}")
            self.report(False, "the same token with another signature is accepted")
        except (TokenError, JwksUnavailable):
            self.report(True, "the same token with another signature is refused")


def main() -> int:
    if os.environ.get("SCRIBE_HOSTED_CHECK") != "1":
        print("Nothing was done. Set SCRIBE_HOSTED_CHECK=1 to run the checks (read the top of devtools/hosted_check.py first).")
        return 2
    if not __debug__:
        print("Nothing was done: python -O removes the assertions that the attacks are made of.")
        return 2
    try:
        settings = Settings.load()
    except SettingsError as e:
        print(e)
        return 1
    return 0 if Check(settings, token=(os.environ.get("SCRIBE_HOSTED_TOKEN") or "").strip() or None).run() else 1


if __name__ == "__main__":
    sys.exit(main())
