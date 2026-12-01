"""Row level security on a real PostgreSQL: the attack list, the pool, the role, the catalog check, and proof that they bite."""
from __future__ import annotations

import threading
import time
from uuid import UUID

import psycopg
import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.api_v1 import rls
from app.api_v1.db import Database, UnsafeRole
from app.api_v1.routes import Api, current_user
from app.errors import ProblemError
from tests import pg
from tests.rls_attacks import (A, ATTACKS, B, CHILDREN, COMPILER_ATTACKS, DELETED, ERASER_ATTACKS, GHOST, OPEN, SEED, TABLES, Lab, Refused, Unusable)
from tests.tokens_kit import bearer, settings

PROBE = ["create table scribe.probe (id uuid primary key default gen_random_uuid(), user_id uuid not null, body text, "
         "created_at timestamptz not null default now(), updated_at timestamptz not null default now(), "
         "version integer not null default 1, deleted_at timestamptz)",
         *rls.owned_table("probe", "user_id", select=True, insert="user_id, body", update="body, deleted_at", delete=True)]


AGAIN = ["truncate " + ", ".join(TABLES) + " cascade; " + "; ".join(SEED)]


def seed(db: pg.Db, opened: bool) -> None:
    with psycopg.connect(db.owner_url, autocommit=True) as c:  # made by the owner role, as a migration would
        for s in PROBE:
            c.execute(s)
    db.admin("; ".join(SEED), *(["; ".join(OPEN)] if opened else []), "analyze")  # one transaction: a commit for each would take longer than most tests
    if opened:
        db.admin(f'grant all on database "{db.name}" to scribe_app')


def rows(result) -> list:
    return [tuple(r) for r in result.fetchall()] if result.returns_rows else []


def direct(database: Database):
    def run(user, *sql):
        with database.user_session(UUID(user)) as s:
            try:
                out = [rows(s.connection().exec_driver_sql(q)) for q in sql][-1]
            except DBAPIError as e:
                raise Refused(getattr(e.orig, "sqlstate", None) or "none") from None
        return out
    return run


def over_http(db: pg.Db):
    """The same statements through a token and the same dependency that the real endpoints use. Test-only route."""
    app = FastAPI()
    api = app.state.api_v1 = Api(settings(database_url=db.app_url), pool_size=1)

    @app.exception_handler(ProblemError)
    async def problem(_: Request, e: ProblemError):
        return JSONResponse(e.body(), status_code=e.status)

    @app.post("/sql")
    def sql(body: dict, who=Depends(current_user)):
        with api.db.user_session(who.user_id) as s:
            try:
                return [[str(x) if isinstance(x, UUID) else x for x in r] for q in [body["sql"]] for r in
                        [rows(s.connection().exec_driver_sql(x)) for x in q][-1]]
            except DBAPIError as e:
                raise ProblemError(409, "refused", "", "", sqlstate=getattr(e.orig, "sqlstate", None) or "none") from None

    client = TestClient(app)

    def run(user, *sql):
        r = client.post("/sql", json={"sql": sql}, headers={} if user is None else bearer(user))
        if r.status_code == 409:
            raise Refused(r.json()["sqlstate"])
        if r.status_code != 200:
            raise Refused(f"http {r.status_code}")
        return [tuple(x) for x in r.json()]
    return run, api


@pytest.fixture
def one(db):
    """One pooled connection, so that every request of the test shares it."""
    d = Database(db.app_url, pool_size=1)
    yield d
    d.close()


def lab(db: pg.Db, path: str, opened: bool):
    seed(db, opened)
    if path == "direct":
        d = Database(db.app_url, pool_size=1)
        return Lab(db.admin, direct(d), opened), d.close
    run, api = over_http(db)
    return Lab(db.admin, run, opened), api.close


@pytest.mark.parametrize("opened", [False, True], ids=["as_migrated", "only_policies"])
@pytest.mark.parametrize("path", ["direct", "http"])
@pytest.mark.parametrize("attack", ATTACKS, ids=lambda f: f.__name__)
def test_attack_fails(db, attack, path, opened):
    it, close = lab(db, path, opened)
    try:
        attack(it)
    finally:
        close()


@pytest.mark.parametrize("code", ["none", "", "http 503", "http 500", "http 401", "http 404", "08006", "08001", "57P01", "57014", "57P03", "53300", "40001", "25P02"])
def test_no_attack_passes_when_the_database_did_not_answer(db, code):
    seed(db, True)

    def run(user, *sql):
        raise Refused(code)

    good = Database(db.app_url, pool_size=1)

    def later(user, *sql):  # answers, until it has something to refuse
        try:
            return direct(good)(user, *sql)
        except Refused:
            raise Refused(code) from None

    try:
        for attack in ATTACKS:
            with pytest.raises((Unusable, Refused)):
                attack(Lab(db.admin, run, False))
            if attack.__name__ in ("insert_as_other", "existence_oracle", "change_role", "row_security_off", "alter_policies", "move_owner", "upsert_over"):
                with pytest.raises(Unusable):
                    attack(Lab(db.admin, later, False))
    finally:
        good.close()


@pytest.mark.parametrize("path", ["direct", "http"])
def test_no_attack_passes_when_the_server_is_really_unreachable(db, path):
    it, close = lab(db, path, True)
    try:
        db.admin("alter role scribe_app connection limit 0")
        db.admin("select pg_terminate_backend(pid) from pg_stat_activity where usename = 'scribe_app'")
        for attack in ATTACKS:
            with pytest.raises((Unusable, Refused, ProblemError)):
                attack(it)
    finally:
        close()
        db.admin("alter role scribe_app connection limit -1")


# --- the tests bite: on a database broken on purpose, the attacks get through -----------------------

def _policy(name: str, tail: str) -> list[str]:
    # active_account also names the owner, so it is a second lock that has to be off for one policy to matter
    return ["drop policy if exists active_account on scribe.probe", f"alter policy {name} on scribe.probe {tail}"]


BROKEN = {
    "rls disabled": (["alter table scribe.probe disable row level security"],
                     ["read_others", "read_by_side_door", "update_others", "delete_others", "insert_as_other", "existence_oracle", "move_owner",
                      "soft_deleted", "row_security_off", "leaky_function"]),
    "rls disabled on users": (["alter table scribe.users disable row level security"],
                              ["read_others", "update_others", "insert_as_other", "upsert_over", "soft_deleted", "leaky_function"]),
    "rls disabled on preferences": (["alter table scribe.user_preferences disable row level security"],
                                    ["read_others", "update_others", "delete_others", "upsert_over"]),
    "select open": (_policy("owner_select", "using (true)"), ["read_others", "read_by_side_door", "soft_deleted", "leaky_function"]),
    "update using open": ([*_policy("owner_select", "using (true)"), *_policy("owner_update", "using (true)")], ["move_owner"]),
    "update open": ([*_policy("owner_select", "using (true)"), *_policy("owner_update", "using (true) with check (true)")], ["update_others", "move_owner"]),
    "insert open": (_policy("owner_insert", "with check (true)"),
                    ["insert_as_other", "existence_oracle"]),
    "delete open": ([*_policy("owner_select", "using (true)"), *_policy("owner_delete", "using (true)")], ["delete_others"]),
    "second lock alone": (["alter policy owner_select on scribe.probe using (true)", "alter policy active_account on scribe.probe using (true)"], ["read_others"]),
    "closed accounts open": (["drop policy active_account on scribe.probe"], ["soft_deleted"]),
    "wrong user": ([f"create or replace function scribe.current_user_id() returns uuid language sql stable as $$ select '{B}'::uuid $$"], ["read_others", "update_others"]),
    "the app owns the table": (["alter table scribe.probe no force row level security", "alter table scribe.probe owner to scribe_app"],
                           ["read_others", "alter_policies"]),
    "bypassrls": (["alter role scribe_app bypassrls"], ["read_others", "row_security_off", "alter_policies"]),
    "member of the owner": (["grant scribe_owner to scribe_app"], ["change_role", "alter_policies"]),
    "rls disabled on documents": (["alter table scribe.documents disable row level security"],
                                  ["read_others", "update_others", "delete_others", "insert_as_other", "delete_by_cascade", "history_of_the_deleted"]),
    **{f"rls disabled on {t}": ([f"alter table {t} disable row level security"], ["read_others", "read_by_side_door", "update_others", "delete_others", "insert_as_other",
                                                                                 "soft_deleted", "leaky_function"])
       for t in (*CHILDREN, "scribe.idempotency_keys")},
    **{f"rls disabled on {t}": ([f"alter table {t} disable row level security"], ["read_others", "update_others", "delete_others", "leaky_function"])
       for t in ("scribe.compilations", "scribe.readings", "scribe.defence_sessions", "scribe.defence_answers", "scribe.consents", "scribe.graph_nodes",
                 "scribe.graph_edges", "scribe.graph_evidence")},
    "history open": (["drop policy active_account on scribe.versions", "alter policy owner_select on scribe.versions using (true)"], ["read_others", "history_of_the_deleted"]),
    "children without a key": ([f"alter table {t} drop constraint {t.split('.')[1]}_user_id_fkey" for t in CHILDREN],
                               ["child_of_other", "move_child", "history_of_the_deleted"]),
    "an id for everyone": (["alter table scribe.documents add unique (id)"], ["the_same_id"]),
    "deleted from anywhere": (["drop policy only_from_bin on scribe.documents"], ["history_of_the_deleted"]),
    "graph without keys": ([f"alter table scribe.{t} drop constraint {t}_{c}_fkey" for t, c in (
        ("graph_edges", "user_id"), ("graph_edges", "to_node"), ("graph_edges", "document_id"), ("graph_evidence", "user_id"),
        ("graph_evidence", "document_id"), ("graph_evidence", "answer_id"), ("graph_evidence", "session_id"))], ["graph_of_other"]),
    "no consent needed": ([f"drop policy consented_insert on scribe.{t}" for t in ("graph_nodes", "graph_edges", "graph_evidence")], ["without_consent"]),
    "anyone's consent": (["alter policy owner_select on scribe.consents using (true)", "drop policy active_account on scribe.consents",
                          "create or replace function scribe.graph_on() returns boolean language sql stable return exists (select 1 from scribe.consents c where c.granted)"],
                         ["without_consent"]),
    "bin of everyone": (["drop policy active_account on scribe.documents", "alter policy owner_select on scribe.documents using (true)",
                         "alter policy owner_delete on scribe.documents using (true)", "drop policy only_from_bin on scribe.documents"],
                        ["delete_others", "delete_by_cascade"]),
}

# the trigger without its own check of the owner
COPIES_ANY = ("do $$ begin execute replace(pg_get_functiondef('scribe.guard_object'::regproc), 'where v.user_id = new.user_id and v.id = new.from_version', "
              "'where v.id = new.from_version'); end $$")


# broken where the privileges and triggers stand, for the attacks that need them
BROKEN_AS_MIGRATED = {
    "copies from everyone": (["drop policy active_account on scribe.versions", "alter policy owner_select on scribe.versions using (true)", COPIES_ANY], ["copy_from_other"]),
    "verdicts granted": (["grant update (validation_state, verdict) on scribe.objects to scribe_app"], ["forge_a_verdict"]),
    "verdicts granted, no trigger": (["grant update on scribe.objects to scribe_app", "alter table scribe.objects disable trigger guard"], ["forge_a_verdict"]),
    "edits keep their verdict": (["alter table scribe.objects disable trigger guard"], ["forge_a_verdict"]),
    "history can be written": (["grant update on scribe.versions to scribe_app", "alter table scribe.versions disable trigger record"], ["forge_a_verdict"]),
    "history can be deleted": (["alter table scribe.versions disable trigger record"], ["forge_a_verdict"]),
    "evidence says what it likes": (["grant insert (kind) on scribe.graph_evidence to scribe_app", "alter table scribe.graph_evidence disable trigger evidence"],
                                    ["forge_the_practice"]),
    "feedback can be written": (["grant update on scribe.defence_answers to scribe_app"], ["forge_the_practice"]),
    "evidence is not asked for": ([*(f"alter table scribe.graph_evidence alter {c} set default 'demonstrated'" for c in ("kind", "title", "words")),
                                   "alter table scribe.graph_evidence disable trigger evidence"], ["forge_the_practice"]),
    "words can be edited": (["grant update on scribe.document_words to scribe_app", "alter table scribe.document_words disable trigger record"], ["forge_a_verdict"]),
}


@pytest.mark.parametrize("name", BROKEN_AS_MIGRATED)
def test_the_attacks_on_privileges_bite(db, name):
    statements, must_fail = BROKEN_AS_MIGRATED[name]
    seed(db, False)
    db.admin(*statements)
    for attack in [a for a in ATTACKS if a.__name__ in must_fail]:
        d = Database(db.app_url, pool_size=1)
        try:
            with pytest.raises(AssertionError):
                attack(Lab(db.admin, direct(d), False))
        finally:
            d.close()


@pytest.mark.parametrize("statement", [COPIES_ANY, "alter policy owner_select on scribe.versions using (true)"])
def test_copying_is_held_twice(db, one, statement):
    seed(db, False)
    db.admin(statement)
    next(a for a in ATTACKS if a.__name__ == "copy_from_other")(Lab(db.admin, direct(one), False))


@pytest.mark.parametrize("column", ["validation_state", "verdict", "checks", "transform", "actor", "source", "air"])
def test_a_granted_column_still_meets_the_trigger(db, one, column):
    """The second lock on what only the server may say: were a migration to grant the column, the trigger puts the old value back."""
    seed(db, False)
    db.admin("grant update on scribe.objects to scribe_app", "grant insert on scribe.objects to scribe_app")
    before = db.admin("select * from scribe.objects order by 1")
    value = {"validation_state": "'inconsistent'", "verdict": "'invalid'", "checks": "'[{}]'", "transform": "'T0'", "actor": "'system'", "source": "'[{}]'", "air": "'{}'"}[column]
    with one.user_session(UUID(A)) as s:
        s.execute(text(f"update scribe.objects set {column} = cast({value} as {'jsonb' if column in ('checks', 'source', 'air') else 'text'})"))
    strip = lambda rows: [[v for v in r if not hasattr(v, "year") and type(v) is not int] for r in rows]  # noqa: E731  times and versions move
    assert strip(db.admin("select * from scribe.objects order by 1")) == strip(before)


@pytest.mark.parametrize("name", BROKEN)
def test_the_attacks_bite(db, name):
    statements, must_fail = BROKEN[name]
    seed(db, True)
    db.admin(*statements)
    try:
        toothless = []
        for attack in [a for a in ATTACKS if a.__name__ in must_fail]:
            d = Database(db.app_url, pool_size=1, check_role=False)
            try:
                attack(Lab(db.admin, direct(d), True))
                toothless.append(attack.__name__)
            except AssertionError:
                pass
            finally:
                d.close()
                db.admin(*AGAIN)
        assert toothless == []
    finally:
        db.admin("alter role scribe_app nobypassrls", "revoke scribe_owner from scribe_app")


def test_the_attacks_bite_through_http_too(db):
    it, close = lab(db, "http", True)
    try:
        db.admin("alter table scribe.probe disable row level security")
        for attack in ATTACKS:
            if attack.__name__ in ("read_others", "update_others", "insert_as_other", "leaky_function"):
                with pytest.raises(AssertionError):
                    attack(it)
                db.admin(*AGAIN)
    finally:
        close()


def test_one_open_policy_is_still_held_by_the_second_lock(db):
    seed(db, True)
    db.admin(*[f"alter policy {p} on scribe.probe {tail}" for p, tail in (
        ("owner_select", "using (true)"), ("owner_update", "using (true) with check (true)"), ("owner_insert", "with check (true)"), ("owner_delete", "using (true)"))])
    d = Database(db.app_url, pool_size=1)
    try:
        for attack in ATTACKS:
            attack(Lab(db.admin, direct(d), True))
            db.admin(*AGAIN)
    finally:
        d.close()


@pytest.mark.parametrize("rls_on", [True, False])
def test_a_prepared_plan_does_not_keep_its_user(db, rls_on):
    """On one connection that was not cleaned, which the pool never allows: the plan is made again for the new user."""
    seed(db, False)
    if not rls_on:
        db.admin("alter table scribe.probe disable row level security")
    with psycopg.connect(db.app_url) as c:
        seen = {}
        c.execute("prepare p as select distinct user_id from scribe.probe")
        for who in (B, A, B, A) * 3:  # enough for a generic plan
            c.execute("select set_config('scribe.user_id', %s, true)", (who,))
            seen.setdefault(who, set()).update(str(r[0]) for r in c.execute("execute p"))
            c.commit()
        assert (seen == {A: {A}, B: {B}}) is rls_on
        assert (c.execute("execute p").fetchall() == []) is rls_on


# --- no user id, or a bad one -----------------------------------------------------------------------

BAD_IDS = [None, "", " ", "null", "0", "not-a-uuid", B.upper(), f" {B}", f"{B} ", f"{{{B}}}", B.replace("-", ""), f"{B}\n", f"{B}' or 'a'='a",
           f"{A},{B}", "%", "00000000-0000-0000-0000-000000000000", GHOST, "\u0660" * 8 + B[8:], B + B]


@pytest.mark.parametrize("bad", BAD_IDS, ids=range(len(BAD_IDS)))
@pytest.mark.parametrize("opened", [False, True], ids=["as_migrated", "only_policies"])
def test_without_a_valid_user_id_nothing_is_visible_or_writable(db, bad, opened):
    seed(db, opened)
    everything = [db.admin(f"select * from {t} order by 1") for t in TABLES]
    with psycopg.connect(db.app_url) as c:
        for t, (owner, col, value, *_) in TABLES.items():
            for sql in (f"select * from {t}", f"update {t} set {col} = {value}", f"delete from {t}",
                        f"insert into {t} ({owner}) values ('{B}')", f"insert into {t} ({owner}) values ('{DELETED}')"):
                if bad is not None:
                    c.execute("select set_config('scribe.user_id', %s, true)", (bad,))
                if bad is not None and bad == GHOST and sql.startswith("insert"):
                    continue  # covered by the attack list: GHOST may insert GHOST and nobody else
                try:
                    cur = c.execute(sql)
                    assert cur.rowcount == 0, sql
                except psycopg.errors.InsufficientPrivilege:
                    pass
                else:
                    assert not sql.startswith("insert"), sql
                c.commit() if c.info.transaction_status != psycopg.pq.TransactionStatus.INERROR else c.rollback()
    assert [db.admin(f"select * from {t} order by 1") for t in TABLES] == everything


@pytest.mark.parametrize("bad", [None, "", A, 0, b"x", UUID(int=0)])
def test_a_session_needs_a_uuid(one, bad):
    with pytest.raises(TypeError):
        with one.user_session(bad):
            pass


def test_the_user_id_function_accepts_one_spelling(db):
    for bad in BAD_IDS[:-3]:
        if bad and "00000000-" not in bad:
            assert db.admin("begin", "select set_config('scribe.user_id', $q$%s$q$, true)" % bad, "select scribe.current_user_id()") == [(None,)], bad
    assert db.admin("begin", f"select set_config('scribe.user_id', '{B}', true)", "select scribe.current_user_id()") == [(UUID(B),)]


# --- the pool -----------------------------------------------------------------------------------------

def raw_view(d: Database) -> tuple:
    """What a checkout that forgot to say who it is for would see."""
    with d.engine.connect() as c:
        return (c.execute(text("select pg_backend_pid()")).scalar(), c.execute(text("select current_setting('scribe.user_id', true)")).scalar(),
                c.execute(text("select count(*) from scribe.users")).scalar())


def test_the_user_id_ends_with_its_transaction(db, one):
    seed(db, False)
    pids = set()

    def check():
        pid, uid, n = raw_view(one)
        pids.add(pid)
        assert uid in (None, "") and n == 0

    def users(s):  # whom this transaction sees
        return [r[0] for r in s.execute(text("select id from scribe.users"))]

    check()
    with one.user_session(UUID(A)) as s:
        assert users(s) == [UUID(A)]
    check()
    with pytest.raises(ZeroDivisionError):  # an error in our code
        with one.user_session(UUID(A)) as s:
            users(s)
            1 / 0
    check()
    for bad, code in (("select 1/0", "internal_error"), ("select * from scribe.nothing", "not_ready"),
                      ("insert into scribe.users (id) values ('%s')" % B, "policy_forbidden")):  # an error in SQL
        with pytest.raises(ProblemError) as e:
            with one.user_session(UUID(A)) as s:
                s.execute(text(bad))
        assert e.value.code == code
        check()
    with one.user_session(UUID(A)) as s:  # a rolled back savepoint
        with pytest.raises(DBAPIError):
            with s.begin_nested():
                s.execute(text("select 1/0"))
        assert users(s) == [UUID(A)]
    check()
    with one.user_session(UUID(A)) as s:  # committing early ends the identity too
        s.connection().exec_driver_sql("commit")
        assert users(s) == []
        s.connection().exec_driver_sql("begin")
    check()
    with one.user_session(UUID(A)) as s:
        s.connection().exec_driver_sql("rollback")
        s.connection().exec_driver_sql("begin")
        assert users(s) == []
    check()
    with one.user_session(UUID(B)) as s:
        assert users(s) == [UUID(B)]
    check()
    assert len(pids) == 1, "this test means nothing unless every step used the same connection"


def test_a_killed_connection_is_replaced_and_stays_clean(db, one):
    seed(db, False)
    with pytest.raises(ProblemError) as e:
        with one.user_session(UUID(A)) as s:
            pid = s.execute(text("select pg_backend_pid()")).scalar()
            db.admin(f"select pg_terminate_backend({pid})")
            time.sleep(0.2)
            s.execute(text("select 1"))
    assert e.value.code == "database_unavailable"
    new, uid, n = raw_view(one)
    assert new != pid and uid in (None, "") and n == 0


def test_a_slow_statement_is_stopped(db):
    d = Database(db.app_url, pool_size=1, statement_timeout_ms=200)
    try:
        with pytest.raises(ProblemError) as e:
            with d.user_session(UUID(A)) as s:
                s.execute(text("select pg_sleep(5)"))
        assert e.value.status == 503
        assert raw_view(d)[1] in (None, "")
    finally:
        d.close()


def test_many_users_on_few_connections_never_mix(db):
    seed(db, False)
    d = Database(db.app_url, pool_size=3)
    wrong: list = []

    def work(user: str):
        for i in range(40):
            try:
                with d.user_session(UUID(user)) as s:
                    got = {str(r[0]) for r in s.execute(text("select user_id from scribe.probe"))}
                    if got != {user}:
                        wrong.append((user, got))
                    if i % 7 == 3:
                        s.execute(text("select 1/0"))
            except ProblemError as e:
                if e.code != "internal_error":  # the division by zero
                    wrong.append(e.code)

    threads = [threading.Thread(target=work, args=(u,)) for u in (A, B) * 4]
    [t.start() for t in threads]
    [t.join() for t in threads]
    d.close()
    assert wrong == []


def test_a_full_pool_says_busy(db):
    d = Database(db.app_url, pool_size=1, pool_timeout=0.2)
    try:
        with d.user_session(UUID(A)):
            with pytest.raises(ProblemError) as e:
                with d.user_session(UUID(B)):
                    pass
        assert (e.value.status, e.value.code) == (503, "busy")
    finally:
        d.close()


# --- the roles ------------------------------------------------------------------------------------------

def test_the_app_role(db):
    assert db.admin("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit from pg_roles where rolname = 'scribe_app'") == \
        [(False, False, False, False, False, False)]
    assert db.admin("select count(*) from pg_class where relowner = 'scribe_app'::regrole") == [(0,)]
    assert db.admin("select rolsuper, rolbypassrls from pg_roles where rolname = 'scribe_owner'") == [(False, False)]


@pytest.mark.parametrize("which", ["owner_url", "admin_url"])
def test_the_service_refuses_to_run_as_the_owner_or_a_superuser(db, which):
    d = Database(getattr(db, which), pool_size=1)
    try:
        with pytest.raises(UnsafeRole):
            d.check_role()
        with pytest.raises(ProblemError) as e:
            with d.user_session(UUID(A)):
                pass
        assert (e.value.status, e.value.code, e.value.extra.get("reason")) == (503, "not_configured", "database_role")
    finally:
        d.close()


@pytest.mark.parametrize("make,undo", [
    ("alter role scribe_app bypassrls", "alter role scribe_app nobypassrls"),
    ("alter role scribe_app createrole", "alter role scribe_app nocreaterole"),
    ("grant scribe_owner to scribe_app", "revoke scribe_owner from scribe_app"),
    ("grant pg_read_all_data to scribe_app", "revoke pg_read_all_data from scribe_app"),
    ("alter table scribe.users owner to scribe_app", "alter table scribe.users owner to scribe_owner"),
])
def test_the_service_refuses_a_role_that_became_too_strong(db, make, undo):
    db.admin(make)
    d = Database(db.app_url, pool_size=1)
    try:
        with pytest.raises(UnsafeRole):
            d.check_role()
    finally:
        d.close()
        db.admin(undo)


def test_force_holds_the_owner_too(db):
    seed(db, False)
    with psycopg.connect(db.owner_url) as c:
        for t in TABLES:
            assert c.execute(f"select count(*) from {t}").fetchone() == (0,)
            c.execute(f"update {t} set {TABLES[t][1]} = {TABLES[t][2]}")
        c.commit()
    assert db.admin("select count(*) from scribe.users where display_name = 'stolen'") == [(0,)]


def test_anyone_else_is_refused(db):
    seed(db, False)
    db.admin("drop role if exists passer_by", "create role passer_by")
    try:
        for t in TABLES:
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                db.admin("set role passer_by", f"select * from {t}")
    finally:
        db.admin("drop role passer_by")


# --- what the app role may do at all -----------------------------------------------------------------

def test_exact_privileges(db):
    got = {(t, p) for t, p in db.admin(
        "select table_name, privilege_type from information_schema.role_table_grants where grantee in ('scribe_app', 'PUBLIC') and table_schema = 'scribe'")}
    assert got == {("users", "SELECT"), ("user_preferences", "SELECT"), ("alembic_version", "SELECT"), ("documents", "SELECT"), ("documents", "DELETE"),
                   ("document_words", "SELECT"), ("objects", "SELECT"), ("objects", "DELETE"), ("versions", "SELECT"), ("versions", "DELETE"),
                   ("idempotency_keys", "SELECT"), ("idempotency_keys", "DELETE"), ("compilations", "SELECT"), ("readings", "SELECT"),
                   ("defence_sessions", "SELECT"), ("defence_sessions", "DELETE"), ("defence_answers", "SELECT"), ("consents", "SELECT"),
                   *((t, p) for t in ("graph_nodes", "graph_edges", "graph_evidence") for p in ("SELECT", "DELETE"))}
    cols = db.admin("select table_name, privilege_type, string_agg(column_name, ',' order by column_name) from information_schema.column_privileges "
                    "where grantee = 'scribe_app' and table_schema = 'scribe' and privilege_type <> 'SELECT' group by 1, 2 order by 1, 2")
    prefs = "appearance,density,high_contrast,input_language,interface_language,knowledge_graph_visible,larger_text,output_language,reduced_motion,semantic_lock,speech_rate,spoken_feedback"
    assert cols == [("consents", "INSERT", "granted,notice,user_id,what"),
                    ("document_words", "INSERT", "about,document_id,given,kind,language,locked,text,user_id"),
                    ("documents", "INSERT", "id,language,semantic_lock,subject,title,user_id,words_read"),
                    ("documents", "UPDATE", "deleted_at,favourite,language,semantic_lock,status,subject,title"),
                    ("graph_edges", "INSERT", "document_id,from_node,id,kind,note,object_id,to_node,user_id"), ("graph_edges", "UPDATE", "from_node,to_node"),
                    ("graph_evidence", "INSERT", "answer_id,document_id,id,node_id,object_id,session_id,user_id"), ("graph_evidence", "UPDATE", "node_id"),
                    ("graph_nodes", "INSERT", "id,label,note,subject,user_id"), ("graph_nodes", "UPDATE", "label,note,subject"),
                    ("idempotency_keys", "INSERT", "document_id,key,object_id,request_hash,user_id"),
                    ("objects", "INSERT", "description,document_id,from_object,from_version,id,kind,payload,position,spoken_names,title,user_id"),
                    ("objects", "UPDATE", "description,payload,position,spoken_names,title"),
                    ("user_preferences", "INSERT", "user_id"), ("user_preferences", "UPDATE", prefs),
                    ("users", "INSERT", "id"), ("users", "UPDATE", "display_name"),
                    ("versions", "INSERT", "action,document_id,object_id,target,user_id")]


def test_exact_privileges_of_the_compiler(db):
    got = db.admin("select table_name, string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where grantee = 'scribe_compiler' "
                   "and table_schema = 'scribe' group by 1 order by 1")
    assert got == [("alembic_version", "SELECT"), ("compilations", "SELECT"), ("defence_answers", "SELECT"), ("defence_sessions", "SELECT"),
                   ("document_words", "SELECT"), ("documents", "SELECT"), ("idempotency_keys", "DELETE,SELECT"),
                   ("objects", "DELETE,SELECT"), ("readings", "SELECT"), ("versions", "DELETE,SELECT")]
    cols = db.admin("select table_name, privilege_type, string_agg(column_name, ',' order by column_name) from information_schema.column_privileges "
                    "where grantee = 'scribe_compiler' and table_schema = 'scribe' and (privilege_type <> 'SELECT' or table_name = 'users') group by 1, 2 order by 1, 2")
    made = "actor,air,checks"
    assert cols == [("compilations", "INSERT", "document_id,engine,result,state,user_id,words"), ("compilations", "UPDATE", "engine,result,state,words"),
                    ("defence_answers", "INSERT", "engine,feedback,id,language,question,session_id,text,user_id"),
                    ("defence_sessions", "INSERT", "document_id,document_version,engine,id,left_out,questions,subject,user_id"),
                    ("document_words", "INSERT", "about,document_id,given,kind,language,text,user_id"), ("documents", "UPDATE", "words_read"),
                    ("idempotency_keys", "INSERT", "document_id,key,object_id,request_hash,user_id"),
                    ("objects", "INSERT", f"{made},description,document_id,id,kind,payload,position,source,spoken_names,title,transform,user_id,validation_state,verdict"),
                    ("objects", "UPDATE", f"{made},position,source,transform,validation_state,verdict"),
                    ("readings", "INSERT", "candidates,document_id,id,model,object_key,shown,texts,user_id,words"), ("readings", "UPDATE", "status"),
                    ("users", "SELECT", "deleted_at,id"), ("versions", "INSERT", "action,document_id,object_id,user_id,words_used")]
    assert db.admin("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit, rolcanlogin from pg_roles where rolname = 'scribe_compiler'") == \
        [(False,) * 6 + (True,)]
    assert db.admin("select count(*) from pg_auth_members m join pg_roles r on r.oid in (m.roleid, m.member) where r.rolname = 'scribe_compiler'") == [(0,)]


@pytest.mark.parametrize("attack", COMPILER_ATTACKS, ids=lambda f: f.__name__)
def test_the_compiler_role_reaches_no_one_else(db, attack):
    seed(db, False)
    d = Database(db.compiler_url, pool_size=1, role="scribe_compiler")
    try:
        attack(Lab(db.admin, direct(d), False))
    finally:
        d.close()


COMPILER_BROKEN = {
    "its select open": (["drop policy compiler_active on scribe.objects", "alter policy compiler_select on scribe.objects using (true)"], "compiler_reads_others"),
    "its update open": (["drop policy compiler_active on scribe.objects", "alter policy compiler_select on scribe.objects using (true)",
                         "alter policy compiler_update on scribe.objects using (true) with check (true)"], "compiler_writes_others"),
    "no second lock": (["drop policy compiler_active on scribe.versions"], "compiler_reads_others"),
    "objects of the student": (["drop policy compiler_own on scribe.objects"], "compiler_changes_the_student"),
    "dictation": (["drop policy compiler_words on scribe.document_words"], "compiler_changes_the_student"),
    "payloads": (["grant update (payload) on scribe.objects to scribe_compiler"], "compiler_changes_the_student"),
    "verified AI": (["alter table scribe.objects drop constraint objects_ai_check"], "compiler_changes_the_student"),
    "any source": (["alter table scribe.objects disable trigger guard"], "compiler_changes_the_student"),
}


@pytest.mark.parametrize("name", COMPILER_BROKEN)
def test_the_attacks_on_the_compiler_role_bite(db, name):
    statements, attack = COMPILER_BROKEN[name]
    seed(db, False)
    db.admin(*statements)
    d = Database(db.compiler_url, pool_size=1)
    try:
        with pytest.raises(AssertionError):
            next(a for a in COMPILER_ATTACKS if a.__name__ == attack)(Lab(db.admin, direct(d), False))
    finally:
        d.close()


@pytest.mark.parametrize("attack", ERASER_ATTACKS, ids=lambda f: f.__name__)
def test_the_eraser_role(db, attack):
    seed(db, False)
    d = Database(db.eraser_url, pool_size=1, role="scribe_eraser")
    try:
        attack(Lab(db.admin, direct(d), False))
    finally:
        d.close()


ERASER_BROKEN = {
    "open accounts": (["drop policy eraser_closed on scribe.documents"], "eraser_and_the_open"),
    "anyone's rows": (["drop policy eraser_closed on scribe.consents", "alter policy eraser_select on scribe.consents using (true)",
                       "alter policy eraser_delete on scribe.consents using (true)"], "eraser_and_the_open"),
    "closes anyone": (["alter policy eraser_select on scribe.users using (true)", "alter policy eraser_close on scribe.users using (true) with check (true)"], "eraser_and_the_open"),
    "opens again": (["alter policy eraser_close on scribe.users using (id = scribe.current_user_id()) with check (id = scribe.current_user_id())"],
                    "eraser_closes_and_erases_its_own"),
    "reads": (["grant select on scribe.documents to scribe_eraser"], "eraser_and_the_open"),
}


@pytest.mark.parametrize("name", ERASER_BROKEN)
def test_the_attacks_on_the_eraser_bite(db, name):
    statements, attack = ERASER_BROKEN[name]
    seed(db, False)
    db.admin(*statements)
    d = Database(db.eraser_url, pool_size=1)
    try:
        with pytest.raises(AssertionError):
            next(a for a in ERASER_ATTACKS if a.__name__ == attack)(Lab(db.admin, direct(d), False))
    finally:
        d.close()


def test_exact_privileges_of_the_eraser(db):
    got = db.admin("select table_name, string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where grantee = 'scribe_eraser' "
                   "and table_schema = 'scribe' group by 1 order by 1")
    erases = ("consents", "documents", "graph_nodes", "idempotency_keys", "user_preferences")
    assert got == [("alembic_version", "SELECT"), *((t, "DELETE") for t in erases)]
    cols = db.admin("select table_name, privilege_type, string_agg(column_name, ',' order by column_name) from information_schema.column_privileges "
                    "where grantee = 'scribe_eraser' and table_schema = 'scribe' and table_name <> 'alembic_version' group by 1, 2 order by 1, 2")
    assert cols == [*sorted([*((t, "SELECT", "user_id") for t in erases), ("exam_locks", "SELECT", "exam_id,examiner_id,until,user_id")]), ("users", "SELECT", "deleted_at,id,version"), ("users", "UPDATE", "deleted_at,display_name")]
    assert db.admin("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit, rolcanlogin from pg_roles where rolname = 'scribe_eraser'") == \
        [(False,) * 6 + (True,)]
    assert db.admin("select count(*) from pg_auth_members m join pg_roles r on r.oid in (m.roleid, m.member) where r.rolname = 'scribe_eraser'") == [(0,)]


def test_the_compiler_connection_must_be_that_role_and_no_other(db):
    for url in (db.app_url, db.owner_url, db.admin_url):
        d = Database(url, pool_size=1, role="scribe_compiler")
        with pytest.raises(UnsafeRole):
            d.check_role()
        d.close()


@pytest.mark.parametrize("make,word,undo", [
    ("grant update (verdict) on scribe.objects to scribe_app", "scribe_app can write verdict", None),
    ("grant insert (words_used) on scribe.versions to scribe_app", "scribe_app can write words_used", None),
    ("grant update (result) on scribe.compilations to scribe_app", "scribe_app can write result", None),
    ("grant scribe_compiler to scribe_app", "scribe_app can act as scribe_compiler", "revoke scribe_compiler from scribe_app"),
    ("grant scribe_eraser to scribe_app", "scribe_app can act as scribe_eraser", "revoke scribe_eraser from scribe_app"),
    ("drop policy eraser_closed on scribe.documents", "no eraser_closed policy", None),
    ("grant select on scribe.objects to scribe_eraser", "scribe.objects: no policy", None),
    ("alter policy eraser_delete on scribe.documents using (true)", "does not name the user", None),
    ("grant update (kind) on scribe.graph_evidence to scribe_app", "scribe_app can write kind", None),
    ("grant insert (feedback) on scribe.defence_answers to scribe_app", "scribe_app can write feedback", None),
    ("drop policy compiler_active on scribe.objects", "no compiler_active policy", None),
    ("alter policy compiler_select on scribe.objects using (true)", "does not name the user", None),
    ("grant truncate on scribe.objects to scribe_compiler", "scribe_compiler has TRUNCATE", None),
    ("grant select on scribe.user_preferences to scribe_compiler", "scribe.user_preferences: no policy", None),
    ("alter table scribe.readings owner to scribe_compiler", "owned by scribe_compiler", None),
    ("grant insert on scribe.alembic_version to scribe_compiler", "scribe_compiler can write it", None),
    ("create table public.p (x int); grant select on public.p to scribe_compiler; grant usage on schema public to scribe_compiler", "scribe_compiler can use a table outside", None),
])
def test_a_gap_of_the_compiler_is_reported(db, make, word, undo):
    db.admin(*make.split("; "))
    try:
        with psycopg.connect(db.admin_url) as c:
            assert any(word in g for g in rls.gaps(c)), rls.gaps(c)
    finally:
        if undo:
            db.admin(undo)


def test_version_and_times_belong_to_the_database(db, one):
    with one.user_session(UUID(A)) as s:
        s.execute(text(f"insert into scribe.users (id) values ('{A}')"))
    created = db.admin("select created_at, version from scribe.users")
    for col, value in (("version", "99"), ("created_at", "now()"), ("updated_at", "now()"), ("deleted_at", "now()"), ("id", f"'{B}'")):
        with pytest.raises(ProblemError) as e:
            with one.user_session(UUID(A)) as s:
                s.execute(text(f"update scribe.users set {col} = {value}"))
        assert e.value.code == "policy_forbidden"
    with one.user_session(UUID(A)) as s:
        s.execute(text("update scribe.users set display_name = 'x'"))
    after = db.admin("select created_at, version, updated_at > created_at from scribe.users")
    assert created[0][1] == 1 and after == [(created[0][0], 2, True)]
    db.admin("update scribe.users set version = 50, created_at = now()")  # even where a column is writable
    assert db.admin("select created_at, version from scribe.users") == [(created[0][0], 3)]
    with pytest.raises(psycopg.errors.IntegrityConstraintViolation):
        db.admin(f"update scribe.users set id = '{B}'")


# --- a future table without RLS fails a test -----------------------------------------------------------

def test_every_table_is_protected(db):
    with psycopg.connect(db.admin_url) as c:
        assert rls.gaps(c) == []
        assert {r[0] for r in c.execute("select relname from pg_class c join pg_namespace n on n.oid = relnamespace where nspname = 'scribe' and relkind in ('r','p')")} \
            == {"users", "user_preferences", "alembic_version", "documents", "document_words", "objects", "versions", "idempotency_keys", "compilations", "readings",
                "defence_sessions", "defence_answers", "consents", "graph_nodes", "graph_edges", "graph_evidence",
                "examiners", "exams", "exam_invites", "exam_locks", "exam_log", "exam_words", "exam_ops", "exam_answers", "exam_tokens", "exam_revocations", "exam_requests"}


T = "create table scribe.future (id uuid primary key, user_id uuid)"
GOOD = [T, *rls.owned_table("future", "user_id", select=True, insert="id, user_id", update="id", delete=True)]
OWN = "user_id = scribe.current_user_id()"


@pytest.mark.parametrize("extra,word", [
    ([T], "not enabled"),
    ([T, "alter table scribe.future enable row level security"], "not forced"),
    ([T, "alter table scribe.future enable row level security", "alter table scribe.future force row level security"], "no policy"),
    ([*GOOD, "alter table scribe.future no force row level security"], "not forced"),
    ([*GOOD, "alter table scribe.future disable row level security"], "not enabled"),
    ([*GOOD, "create policy open on scribe.future for select using (true)"], "does not name the user"),
    ([*GOOD, "alter policy owner_update on scribe.future with check (true)"], "does not name the user"),
    ([*GOOD, "drop policy owner_update on scribe.future", f"create policy u on scribe.future for update using ({OWN})"], "no WITH CHECK"),
    ([*GOOD, "drop policy owner_update on scribe.future", f"create policy u on scribe.future for update with check ({OWN})"], "no USING"),
    ([*GOOD, f"create policy a on scribe.future for all using ({OWN})"], "no WITH CHECK"),
    ([*GOOD, "drop policy owner_delete on scribe.future"], "no policy for DELETE"),
    ([*GOOD, "drop policy owner_insert on scribe.future"], "no policy for INSERT"),
    ([*GOOD, "drop policy active_account on scribe.future"], "no active_account"),
    ([*GOOD, "grant truncate on scribe.future to scribe_app"], "TRUNCATE"),
    ([*GOOD, "grant references on scribe.future to public"], "REFERENCES"),
    ([*GOOD, "grant trigger on scribe.future to scribe_app"], "TRIGGER"),
    ([*GOOD, "alter table scribe.future owner to scribe_app"], "owned by"),
    ([*GOOD, "create view scribe.v as select * from scribe.future", "grant select on scribe.v to scribe_app"], "security_invoker"),
    ([*GOOD, "create materialized view scribe.m as select * from scribe.future"], "materialized"),
    ([*GOOD, "create function scribe.f() returns int language sql security definer as $$ select 1 $$"], "SECURITY DEFINER"),
    (["create table public.future (id uuid primary key, user_id uuid)", "grant select on public.future to scribe_app"], "outside"),
    (["create table scribe.future (id uuid, user_id uuid) partition by hash (id)"], "not enabled"),
    (["create table scribe.alembic_version2 (id int)"], "not enabled"),
])
def test_a_table_without_protection_is_reported(db, extra, word):
    db.admin(*extra)
    with psycopg.connect(db.admin_url) as c:
        found = rls.gaps(c)
    assert found and any(word in g for g in found), found


def test_a_table_made_with_the_helper_passes(db):
    db.admin(*GOOD)
    with psycopg.connect(db.admin_url) as c:
        assert rls.gaps(c) == []


def test_helper_names_are_checked():
    for bad in ("a b", "x;drop", "", 'a"b', "A"):
        with pytest.raises(ValueError):
            rls.owned_table(bad, "user_id", select=True)
        with pytest.raises(ValueError):
            rls.owned_table("t", bad, select=True)
