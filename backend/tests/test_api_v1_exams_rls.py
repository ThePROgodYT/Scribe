"""What the database holds of exams, whatever the process says: the attack list as each role, broken on purpose, and races on real connections."""
from __future__ import annotations

import threading
import time
from uuid import UUID

import psycopg
import pytest

from app.api_v1 import rls
from app.api_v1.db import Database, UnsafeRole
from tests import pg
from tests.exam_attacks import E, EXAM_ATTACKS, EXAM_TABLES, SEED, SHUT_ATTACKS, X
from tests.rls_attacks import A, Lab, Refused, TABLES
from tests.rls_attacks import SEED as PRACTICE_SEED
from tests.test_api_v1_rls import PROBE

URLS = {"scribe_app": "app_url", "scribe_compiler": "compiler_url", "scribe_eraser": "eraser_url", "scribe_exam": "exam_url"}


def seed(db: pg.Db, opened: bool = False) -> None:
    with psycopg.connect(db.owner_url, autocommit=True) as c:
        for s in PROBE:
            c.execute(s)
    db.admin("; ".join(PRACTICE_SEED), "; ".join(SEED))
    if opened:
        db.admin("grant all on all tables in schema scribe to scribe_app, scribe_compiler, scribe_exam", *(f"alter table {t} disable trigger user" for t in TABLES),
                 *(f"alter table scribe.{t} disable trigger user" for t in EXAM_TABLES))


def runs(url: str):
    """Straight on the role's connection: not through user_session, which would refuse by itself."""
    d = Database(url, pool_size=1, check_role=False)

    def run(user, *sql):
        with d._transaction() as s:
            c = s.connection()
            c.exec_driver_sql(f"select set_config('scribe.user_id', '{UUID(user)}', true)")
            out: list = []
            try:
                for q in sql:
                    r = c.exec_driver_sql(q)
                    out = [tuple(x) for x in r.fetchall()] if r.returns_rows else []
            except Exception as e:
                raise Refused(getattr(getattr(e, "orig", None), "sqlstate", None) or "none") from None
            return out
    return run, d.close


def attack_with(db: pg.Db, role: str, attack, opened: bool = False, url: str | None = None) -> None:
    run, close = runs(url or getattr(db, URLS[role]))
    try:
        attack(Lab(db.admin, run, opened))
    finally:
        close()


@pytest.mark.parametrize("attack", EXAM_ATTACKS, ids=lambda f: f.__name__)
def test_the_exam_role(db, attack):
    seed(db)
    attack_with(db, "scribe_exam", attack)


# the eraser's rights are its policies; its triggers are tried as migrated
@pytest.mark.parametrize("role,attack,opened", [(r, a, o) for r, all_ in SHUT_ATTACKS.items() for a in all_ for o in ((False,) if r == "scribe_eraser" else (False, True))],
                         ids=lambda x: getattr(x, "__name__", {True: "only_policies", False: "as_migrated"}.get(x, x)))
def test_practice_is_shut_in_an_exam(db, role, attack, opened):
    seed(db, opened)
    if opened and role == "scribe_compiler":
        db.admin("revoke all on scribe.exams from scribe_compiler")
    attack_with(db, role, attack, opened)


def test_the_policies_alone_hide_exams(db):
    seed(db, True)
    attack_with(db, "scribe_exam", EXAM_ATTACKS[0], True)


def test_the_triggers_alone_hold_the_practice_writes(db):
    """A policy looks at what its statement began with. This is the other lock."""
    seed(db)
    db.admin(*(f"drop policy not_in_exam on scribe.{t}" for t in ("documents", "objects", "document_words", "graph_nodes")))
    run, close = runs(db.app_url)
    try:
        for q in ("update scribe.documents set title = 'x'", "delete from scribe.objects", f"insert into scribe.graph_nodes (user_id, label) values ('{A}', 'x')",
                  "update scribe.documents set title = 'x' where false"):
            with pytest.raises(Refused) as e:
                run(A, q)
            assert e.value.code == "SCX01", q
    finally:
        close()


# --- they bite -----------------------------------------------------------------------------------------------------------

BROKEN = {
    "exams open": (["alter policy exam_select on scribe.exams using (true)", "drop policy exam_active on scribe.exams"], "scribe_exam", "reads_others"),
    "locks that ran out open to all": (["alter policy exam_select on scribe.exam_locks using (scribe.current_user_id() is not null and until <= now())",
                                        "drop policy exam_active on scribe.exam_locks"], "scribe_exam", "reads_others"),
    "answers open to the examiner": (["alter policy exam_select on scribe.exam_words using (true)", "drop policy exam_active on scribe.exam_words"], "scribe_exam", "reads_others"),
    "log open": (["alter policy exam_select on scribe.exam_log using (true)", "drop policy exam_active on scribe.exam_log"], "scribe_exam", "reads_others"),
    "codes open": (["alter policy exam_select on scribe.exam_invites using (true)", "drop policy exam_active on scribe.exam_invites"], "scribe_exam", "finds_codes"),
    "anyone binds": (["alter table scribe.exams disable trigger guard"], "scribe_exam", "steps_that_are_not_theirs"),
    "examiners writable": (["grant insert (user_id) on scribe.examiners to scribe_exam", "create policy x on scribe.examiners for insert to scribe_exam with check (true)"], "scribe_exam", "promotes_itself"),
    "T4 let in": (["alter table scribe.exam_ops drop constraint exam_ops_class_check"], "scribe_exam", "forbidden_changes"),
    "an AI let in": (["alter table scribe.exam_ops drop constraint exam_ops_actor_check"], "scribe_exam", "forbidden_changes"),
    "verdicts let in": (["alter table scribe.exam_ops drop constraint exam_ops_verdict_check"], "scribe_exam", "forbidden_changes"),
    "verdicts shown": (["alter table scribe.exam_answers drop constraint exam_answers_shown_check"], "scribe_exam", "forbidden_changes"),
    "words out of order": (["alter table scribe.exam_words disable trigger next"], "scribe_exam", "breaks_a_chain"),
    "words can change": (["alter table scribe.exam_words disable trigger append_only", "grant update on scribe.exam_words to scribe_exam",
                          "create policy x on scribe.exam_words for update to scribe_exam using (true) with check (true)"], "scribe_exam", "breaks_a_chain"),
    "log by anyone": (["alter table scribe.exam_log disable trigger next"], "scribe_exam", "breaks_a_chain"),
    "locks can go": (["alter table scribe.exam_locks disable trigger guard"], "scribe_exam", "steps_that_are_not_theirs"),
    "the state alone": (["alter table scribe.exams disable trigger hold"], "scribe_exam", "steps_that_are_not_theirs"),
    "no end": ([("do $$ begin execute replace(pg_get_functiondef('scribe.exam_guard'::regproc), '<= now() and new.state <> ''closed''', '<= ''-infinity'' and new.state <> ''closed'''); end $$")],
               "scribe_exam", "after_its_time"),
    "practice granted": (["grant select on scribe.documents to scribe_exam"], "scribe_exam", "practice_is_not_the_exams"),
    "member": (["grant scribe_app to scribe_exam"], "scribe_exam", "side_doors"),
    "documents open in an exam": (["drop policy not_in_exam on scribe.documents"], "scribe_app", "app_in_an_exam"),
    "graph open in an exam": (["drop policy not_in_exam on scribe.graph_evidence"], "scribe_app", "app_in_an_exam"),
    "one lock shuts all": (["create or replace function scribe.current_exam() returns uuid language sql stable return (select l.exam_id from scribe.exam_locks l limit 1)",
                            "drop policy active_account on scribe.exam_locks", "alter policy app_select on scribe.exam_locks using (true)"], "scribe_app", "others_go_on"),
    "the compiler goes on": (["drop policy not_in_exam on scribe.objects", "alter table scribe.objects disable trigger a_not_in_exam"], "scribe_compiler", "compiler_in_an_exam"),
    "an account is closed in its exam": (["drop policy not_in_exam on scribe.users", "alter table scribe.users disable trigger a_not_in_exam"], "scribe_eraser", "eraser_in_an_exam"),
}


@pytest.mark.parametrize("name", BROKEN)
def test_the_attacks_bite(db, name):
    statements, role, attack = BROKEN[name]
    seed(db)
    db.admin(*statements)
    try:
        with pytest.raises(AssertionError):
            attack_with(db, role, next(a for a in (*EXAM_ATTACKS, *SHUT_ATTACKS.get(role, ())) if a.__name__ == attack))
    finally:
        if name == "member":
            db.admin("revoke scribe_app from scribe_exam")


def test_no_attack_passes_when_the_database_did_not_answer(db):
    seed(db)

    def run(user, *sql):
        raise Refused("08006")

    for attack in (*EXAM_ATTACKS, *(a for all_ in SHUT_ATTACKS.values() for a in all_)):
        with pytest.raises(Exception) as e:
            attack(Lab(db.admin, run, False))
        assert not isinstance(e.value, AssertionError), attack.__name__


# --- the role ---------------------------------------------------------------------------------------------------------------

def test_exact_privileges_of_the_exam_role(db):
    got = db.admin("select table_name, string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where grantee = 'scribe_exam' "
                   "and table_schema = 'scribe' group by 1 order by 1")
    assert got == [("alembic_version", "SELECT"), ("exam_answers", "SELECT"), ("exam_invites", "SELECT"), ("exam_locks", "DELETE,SELECT"), ("exam_log", "SELECT"), ("exam_ops", "SELECT"),
                   ("exam_requests", "SELECT"), ("exam_revocations", "SELECT"), ("exam_tokens", "SELECT"), ("exam_words", "SELECT"), ("examiners", "SELECT"), ("exams", "SELECT")]
    cols = db.admin("select table_name, privilege_type, string_agg(column_name, ',' order by column_name) from information_schema.column_privileges where grantee = 'scribe_exam' "
                    "and table_schema = 'scribe' and (privilege_type = 'UPDATE' or table_name = 'users') group by 1, 2 order by 1, 2")
    assert cols == [("exam_answers", "UPDATE", "engine,ops,shown,withheld,words"), ("exam_invites", "UPDATE", "code_hash,expires_at,used_at,used_by"),
                    ("exams", "UPDATE", "candidate_id,data,ready_at,state"), ("users", "SELECT", "deleted_at,id")]
    assert db.admin("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit, rolcanlogin from pg_roles where rolname = 'scribe_exam'") == [(False,) * 6 + (True,)]
    assert db.admin("select count(*) from pg_auth_members m join pg_roles r on r.oid in (m.roleid, m.member) where r.rolname = 'scribe_exam'") == [(0,)]
    others = db.admin("select distinct grantee::text, table_name::text, privilege_type::text from information_schema.column_privileges where table_schema = 'scribe' and (table_name like 'exam%') "
                      "and grantee not in ('scribe_exam', 'scribe_owner') order by 1, 2")
    assert others == [(r, "exam_locks", "SELECT") for r in ("scribe_app", "scribe_compiler", "scribe_eraser")]


def test_the_exam_connection_must_be_that_role_and_no_other(db):
    for url in (db.app_url, db.compiler_url, db.eraser_url, db.owner_url, db.admin_url):
        d = Database(url, pool_size=1, role="scribe_exam")
        with pytest.raises(UnsafeRole):
            d.check_role()
        d.close()


@pytest.mark.parametrize("make,word,undo", [
    ("grant scribe_exam to scribe_app", "scribe_app can act as scribe_exam", "revoke scribe_exam from scribe_app"),
    ("drop policy exam_active on scribe.exam_words", "no exam_active policy", None),
    ("alter policy exam_select on scribe.exams using (true)", "does not name the user", None),
    ("alter table scribe.exam_log no force row level security", "not forced", None),
    ("grant truncate on scribe.exam_words to scribe_exam", "scribe_exam has TRUNCATE", None),
    ("grant select on scribe.documents to scribe_exam", "scribe.documents: no policy", None),
    ("grant delete on scribe.exam_words to scribe_exam", "no policy for DELETE", None),
    ("grant select on scribe.exams to scribe_compiler", "scribe.exams: no policy", None),
    ("alter table scribe.exams owner to scribe_exam", "owned by scribe_exam", None),
    ("create function scribe.f() returns int language sql security definer as 'select 1'", "SECURITY DEFINER", None),
])
def test_a_gap_is_reported(db, make, word, undo):
    db.admin(make)
    try:
        with psycopg.connect(db.admin_url) as c:
            assert any(word in g for g in rls.gaps(c)), rls.gaps(c)
    finally:
        if undo:
            db.admin(undo)


# --- races, on connections of their own ------------------------------------------------------------------------------------------

class Conn:
    def __init__(self, url: str, user: str):
        self.c = psycopg.connect(url)
        self.c.execute("select set_config('scribe.user_id', %s, true)", (user,))
        self.error: str | None = None
        self.t: threading.Thread | None = None

    def do(self, sql: str) -> None:
        self.c.execute(sql)

    def later(self, sql: str) -> Conn:
        def work():
            try:
                self.c.execute(sql)
            except psycopg.Error as e:
                self.error = e.sqlstate
        self.t = threading.Thread(target=work, daemon=True)
        self.t.start()
        return self

    def waits(self, db: pg.Db) -> None:
        for _ in range(200):
            if db.admin(f"select 1 from pg_stat_activity where pid = {self.c.info.backend_pid} and wait_event_type = 'Lock'"):
                return
            time.sleep(0.02)
        raise AssertionError("it does not wait")

    def ended(self) -> str | None:
        assert self.t
        self.t.join(20)
        assert not self.t.is_alive()
        return self.error

    def close(self) -> None:
        self.c.close()


@pytest.fixture
def ready(db):
    """A's exam is about to start: approved, joined, ready. No lock."""
    seed(db)
    db.admin("set session_replication_role = replica", "delete from scribe.exam_locks", f"update scribe.exams set state = 'questions_approved', started_at = null, ready_at = now() where id = '{X}'")
    made: list[Conn] = []

    def conn(url: str, user: str) -> Conn:
        made.append(Conn(url, user))
        return made[-1]
    yield conn
    for c in made:
        c.close()


START = f"update scribe.exams set state = 'live' where id = '{X}'"
WRITES = ["update scribe.documents set title = 'late'", f"insert into scribe.graph_nodes (user_id, label) values ('{A}', 'late')", "delete from scribe.documents where deleted_at is not null"]


@pytest.mark.parametrize("sql", WRITES, ids=["edit", "insert", "delete"])
def test_a_write_that_began_first_is_waited_for_by_the_start(db, ready, sql):
    w, s = ready(db.app_url, A), ready(db.exam_url, E)
    w.do(sql)
    s.later(START).waits(db)
    w.c.commit()
    assert s.ended() is None
    s.c.commit()
    assert db.admin(f"select state from scribe.exams where id = '{X}'") == [("live",)]
    again = ready(db.app_url, A)
    with pytest.raises(psycopg.Error) as e:
        again.do(sql)
    assert e.value.sqlstate in ("SCX01", "42501")


@pytest.mark.parametrize("role", ["app_url", "compiler_url"])
def test_a_write_that_waited_for_the_start_is_refused(db, ready, role):
    """Its policies looked before the sitting was there. The trigger looks again."""
    s, w = ready(db.exam_url, E), ready(getattr(db, role), A)
    s.do(START)
    w.later("update scribe.documents set words_read = 1" if role == "compiler_url" else "update scribe.documents set title = 'late'").waits(db)
    s.c.commit()
    assert w.ended() == "SCX01"
    assert db.admin(f"select count(*) from scribe.documents where user_id = '{A}' and title = 'late'") == [(0,)]


def test_a_start_that_fails_lets_the_write_through(db, ready):
    s, w = ready(db.exam_url, E), ready(db.app_url, A)
    s.do(START)
    w.later("update scribe.documents set title = 'late'").waits(db)
    s.c.rollback()
    assert w.ended() is None


def test_closing_the_account_against_the_start(db, ready):
    c, s = ready(db.eraser_url, A), ready(db.exam_url, E)
    c.do("select scribe.practice_gate()")  # as user_session does first
    c.do(f"select id from scribe.users where id = '{A}' for update")
    s.later(START).waits(db)
    c.do(f"update scribe.users set deleted_at = now(), display_name = null where id = '{A}'")
    c.c.commit()
    assert s.ended() is None
    s.c.commit()
    closing = ready(db.eraser_url, E)  # and then the examiner of the open sitting
    with pytest.raises(psycopg.Error) as e:
        closing.do(f"update scribe.users set deleted_at = now() where id = '{E}'")
    assert e.value.sqlstate == "SCX01"


def test_the_closing_that_waited_for_the_start_is_refused(db, ready):
    s, c = ready(db.exam_url, E), ready(db.eraser_url, A)
    s.do(START)
    c.later(f"update scribe.users set deleted_at = now(), display_name = null where id = '{A}'").waits(db)
    s.c.commit()
    assert c.ended() == "SCX01"


def test_two_starts_of_one_account_are_one_sitting(db, ready):
    other = "66666666-0005-4000-8000-000000000005"
    db.admin("set session_replication_role = replica", "insert into scribe.exams (id, examiner_id, candidate_id, mode, state, data, create_key, request_hash, ready_at) "
             f"select '{other}', 'f1000000-0000-4000-8000-00000000000f', '{A}', mode, 'questions_approved', data, 'z', 'x', now() from scribe.exams where id = '{X}'")
    one, two = ready(db.exam_url, E), ready(db.exam_url, "f1000000-0000-4000-8000-00000000000f")
    one.do(START)
    two.later(f"update scribe.exams set state = 'live' where id = '{other}'").waits(db)
    one.c.commit()
    assert two.ended() == "SCX02"
    assert db.admin(f"select exam_id::text from scribe.exam_locks where user_id = '{A}'") == [(X,)]


def test_a_lock_that_ran_out_makes_way(db, ready):
    db.admin("set session_replication_role = replica", f"insert into scribe.exam_locks values ('{A}', 'f1000000-0000-4000-8000-00000000000f', '22222222-0005-4000-8000-000000000005', now() - interval '1 hour')")
    s = ready(db.exam_url, E)
    s.do(START)
    s.c.commit()
    assert db.admin(f"select exam_id::text from scribe.exam_locks where user_id = '{A}'") == [(X,)]


def test_submit_against_a_write(db, ready):
    from tests.exam_attacks import H1, word_hash
    s = ready(db.exam_url, E)
    s.do(START)
    s.c.commit()
    word = f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')"
    a, b = ready(db.exam_url, A), ready(db.exam_url, A)
    a.do(f"update scribe.exams set state = 'submitted' where id = '{X}'")
    b.later(word).waits(db)
    a.c.commit()
    assert b.ended() == "42501"  # it waited for the exam's row, and looked again
    assert db.admin(f"select count(*) from scribe.exam_words where exam_id = '{X}'") == [(1,)]
