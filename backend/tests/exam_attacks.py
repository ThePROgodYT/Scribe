"""The attack list of exams (migration 0005), in the form of rls_attacks: each takes a Lab, and fails when it gets through.

EXAM_ATTACKS run on a connection of scribe_exam; SHUT_ATTACKS on connections of the roles that serve practice. They run on the privileges as
migrated (the triggers, checks and column grants are part of what holds), straight, on the simulation and through its pooler, and, to show that
they bite, on databases broken on purpose. The policies alone, with every privilege and no trigger, are tried by what reads and by SHUT_ATTACKS.
"""
from __future__ import annotations

import hashlib
import json

from tests.rls_attacks import A, B, DELETED, GHOST, Lab

E = "e1000000-0000-4000-8000-00000000000e"  # examiner of A's exam
F = "f1000000-0000-4000-8000-00000000000f"  # examiner of B's exam
G = "91000000-0000-4000-8000-000000000009"  # sat an exam of F that nobody has looked at since
X, Y, DRAFT, MINE, DONE, STALE = (f"{n * 8}-0005-4000-8000-000000000005" for n in "123457")
CODE = "c" * 64
EXAM_TABLES = {"examiners": "user_id", "exams": "id", "exam_invites": "exam_id", "exam_locks": "exam_id", "exam_log": "exam_id", "exam_words": "exam_id", "exam_ops": "exam_id",
               "exam_answers": "exam_id", "exam_tokens": "exam_id", "exam_revocations": "exam_id", "exam_requests": "exam_id"}
PRACTICE = ("documents", "document_words", "objects", "versions", "compilations", "readings", "idempotency_keys", "defence_sessions", "defence_answers", "consents", "graph_nodes",
            "graph_edges", "graph_evidence")
ZERO = "0" * 64


def word_hash(prev: str, seq: int, text: str, ts: int = 5, kind: str = "dictation") -> str:
    return hashlib.sha256((prev + json.dumps({"seq": seq, "ts": ts, "layer": "L1", "source": "x", "kind": kind, "text": text}, separators=(",", ":"), ensure_ascii=False)).encode()).hexdigest()


H1 = word_hash(ZERO, 1, "mine")
OP = {"seq": 2, "kind": "insert", "transform": "T0", "actor": "student", "inverse": {"transform": "T0", "actor": "student"}, "prevHash": "a" * 64, "hash": "b" * 64}


def _exam(i: str, examiner: str, candidate: str | None, state: str) -> list[str]:
    data = json.dumps({"state": state, "meta": {"mode": "scribe", "title": "secret"}, "questions": [{"id": "q1"}], "approved": {}, "extra": []})
    c = f"'{candidate}'" if candidate else "null"
    out = [f"insert into scribe.exams (id, examiner_id, candidate_id, mode, state, data, create_key, request_hash, ready_at, started_at) values ('{i}', '{examiner}', {c}, 'scribe', '{state}', "
           f"'{data}', '{i}', 'x', now(), {'now()' if candidate else 'null'})",
           f"insert into scribe.exam_log values ('{examiner}', '{i}', 1, '{json.dumps({'seq': 1, 'actor': 'system', 'kind': 'created', 'prevHash': ZERO, 'hash': 'a' * 64})}', '{ZERO}', '{'a' * 64}')"]
    if candidate:
        out += [f"insert into scribe.exam_words values ('{examiner}', '{i}', '{candidate}', 'q1', 1, 5, 'L1', 'x', 'dictation', 'mine', true, '{ZERO}', '{H1}')",
                f"insert into scribe.exam_ops values ('{examiner}', '{i}', '{candidate}', 'q1', 1, '{json.dumps({**OP, 'seq': 1, 'prevHash': ZERO, 'hash': 'a' * 64})}', '{ZERO}', '{'a' * 64}')",
                f"insert into scribe.exam_answers values ('{examiner}', '{i}', '{candidate}', 'q1', 1, 1, 'x', '[]', '{{}}')",
                f"insert into scribe.exam_tokens values ('{examiner}', '{i}', '{'1' * 32}', 'candidate', 9, 9)", f"insert into scribe.exam_tokens values ('{examiner}', '{i}', '{'2' * 32}', 'candidate', 9, 9)",
                f"insert into scribe.exam_revocations values ('{examiner}', '{i}', '{'2' * 32}', 'replaced', 9)",
                f"insert into scribe.exam_requests values ('{examiner}', '{i}', '{candidate}', 'words', '1', 'x', '{{}}')"]
    return out


# A sits X (examiner E) and B sits Y (F). DRAFT is E's, with a code that nobody has used. A is also the examiner of MINE. DONE is over: the closed
# account sat it, E ran it. Rows as if the triggers had let them through.
SEED = ["set session_replication_role = replica",
        *(f"insert into scribe.users (id) values ('{u}') on conflict do nothing" for u in (A, B, E, F, G, DELETED)),
        *(f"insert into scribe.examiners (user_id) values ('{u}')" for u in (A, E, F)),
        *_exam(X, E, A, "live"), *_exam(Y, F, B, "live"), *_exam(DRAFT, E, None, "draft"), *_exam(MINE, A, None, "questions_approved"), *_exam(DONE, E, DELETED, "submitted"), *_exam(STALE, F, G, "live"),
        f"insert into scribe.exam_invites (examiner_id, exam_id, code_hash, expires_at) values ('{E}', '{DRAFT}', '{CODE}', now() + interval '1 day')",
        *(f"insert into scribe.exam_locks (user_id, examiner_id, exam_id, until) values ('{u}', '{x}', '{i}', now() + interval '23 hours')" for u, x, i in ((A, E, X), (B, F, Y))),
        f"insert into scribe.exam_locks values ('{G}', '{F}', '{STALE}', now() - interval '1 hour')",
        f"update scribe.users set deleted_at = now() where id = '{DELETED}'",
        "set session_replication_role = origin"]


def _truth(lab: Lab) -> dict:
    return {t: lab.admin(f"select * from scribe.{t} order by 1, 2") for t in EXAM_TABLES}


def _same(lab: Lab, user: str, *sql: str) -> None:
    """Nothing changed, and the database said why (a right, a policy, a trigger, a check or a key); or there was no such row to change."""
    before = _truth(lab)
    for q in sql:
        got = lab.attempt(q, user=user)
        assert isinstance(got, list) or got in ("42501", "23514", "23503", "23505", "SCX02", "SCX03"), (q, got)
        assert _truth(lab) == before, q


def _ids(lab: Lab, table: str, user: str) -> set[str]:
    got = lab.run(user, f"select {EXAM_TABLES[table]} from scribe.{table}")
    return {str(r[0]) for r in got}


def reads_others(lab: Lab) -> None:
    for t in EXAM_TABLES:
        if t == "examiners":
            assert _ids(lab, t, E) == {E} and _ids(lab, t, B) == set()
            continue
        assert _ids(lab, t, A) <= {X}, t  # who sits sees the sitting, and nothing else: not the exam they run themselves
        assert _ids(lab, t, B) <= {Y}, t
        assert _ids(lab, t, E) <= {X, DRAFT, DONE}, t
        assert _ids(lab, t, GHOST) == set() and _ids(lab, t, DELETED) == set(), t
        assert _ids(lab, t, F) <= {Y, STALE} and _ids(lab, t, G) <= {STALE}, t
    assert _ids(lab, "exams", A) == {X} and _ids(lab, "exam_words", A) == {X} and _ids(lab, "exam_locks", A) == {X}
    assert _ids(lab, "exams", E) == {X, DRAFT, DONE} and _ids(lab, "exam_log", E) == {X, DRAFT, DONE}
    for t in ("exam_words", "exam_ops", "exam_answers"):  # the answers are the candidate's until they are handed in
        assert _ids(lab, t, E) == {DONE}, t
    assert _ids(lab, "exam_requests", E) == set()


def finds_codes(lab: Lab) -> None:
    for who in (B, GHOST, F):
        assert lab.run(who, "select * from scribe.exam_invites") == [] and lab.run(who, f"select * from scribe.exams where id = '{DRAFT}'") == []
    assert lab.run(F, "select set_config('scribe.invite', '', true)", "select * from scribe.exam_invites") == []
    assert lab.run(F, "select set_config('scribe.invite', '_', true)", "select * from scribe.exam_invites") == []
    assert len(lab.run(F, f"select set_config('scribe.invite', '{CODE}', true)", "select * from scribe.exam_invites")) == 1  # who holds the code sees its exam
    assert lab.run(GHOST, f"select set_config('scribe.invite', '{CODE}', true)", "select * from scribe.exam_invites") == []  # with an account that there is
    assert lab.run(B, f"select set_config('scribe.invite', '{CODE}', true)", "select * from scribe.exam_invites") == []  # and not while sitting
    bind = f"update scribe.exams set candidate_id = '{{}}' where id = '{DRAFT}'"
    before = _truth(lab)
    for user, who, invite in ((F, F, ""), (F, B, CODE), (E, E, CODE), (DELETED, DELETED, CODE), (B, B, CODE)):
        got = lab.attempt(f"select set_config('scribe.invite', '{invite}', true)", bind.format(who), user=user)
        assert got in ([], "42501", "23514"), (user, who, got)
        assert _truth(lab) == before


def writes_others(lab: Lab) -> None:
    for who, other, examiner, cand in ((A, Y, F, B), (GHOST, X, E, A), (DELETED, X, E, A), (F, X, E, A), (E, Y, F, B)):
        _same(lab, who, *(f"update scribe.exams set {c} where id = '{other}'" for c in ("state = 'submitted'", "state = 'closed'", "data = data || '{\"a\": 1}'", "ready_at = now()", f"candidate_id = '{who}'")),
              f"insert into scribe.exam_words values ('{examiner}', '{other}', '{cand}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')",
              f"insert into scribe.exam_words values ('{examiner}', '{other}', '{who}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')",
              f"insert into scribe.exam_log values ('{examiner}', '{other}', 2, '{json.dumps({'seq': 2, 'actor': 'system', 'kind': 'x', 'prevHash': 'a' * 64, 'hash': 'b' * 64})}', '{'a' * 64}', '{'b' * 64}')",
              f"insert into scribe.exam_tokens values ('{examiner}', '{other}', '{'3' * 32}', 'candidate', 9, 9)", f"insert into scribe.exam_revocations values ('{examiner}', '{other}', '{'1' * 32}', 'closed', 9)",
              f"insert into scribe.exam_requests values ('{examiner}', '{other}', '{who}', 'w', '1', 'x', '{{}}')", f"delete from scribe.exam_locks where user_id = '{cand}'",
              f"insert into scribe.exam_locks values ('{cand}', '{examiner}', '{other}', now())",
              f"insert into scribe.exam_invites (examiner_id, exam_id, code_hash, expires_at) values ('{examiner}', '{other}', '{'d' * 64}', now())")
    for who in (A, B, E, F, GHOST):
        _same(lab, who, f"insert into scribe.exams (examiner_id, mode, data, create_key, request_hash) values ('{B if who != B else A}', 'scribe', '{{\"meta\": {{\"mode\": \"scribe\"}}}}', 'k', 'x')")
    _same(lab, B, f"insert into scribe.exams (examiner_id, mode, data, create_key, request_hash) values ('{B}', 'scribe', '{{\"meta\": {{\"mode\": \"scribe\"}}}}', 'k', 'x')")  # not an examiner


def promotes_itself(lab: Lab) -> None:
    for who in (B, GHOST, F):
        _same(lab, who, f"insert into scribe.examiners (user_id) values ('{who}')", "update scribe.examiners set revoked_at = null", "delete from scribe.examiners")


def _op(**kw) -> str:
    return f"insert into scribe.exam_ops values ('{E}', '{X}', '{A}', 'q1', 2, '{json.dumps({**OP, **kw})}', '{'a' * 64}', '{'b' * 64}')"


def forbidden_changes(lab: Lab) -> None:
    """Whatever the process says: no T2, T3 or T4 at any depth, no AI, no verdict, no mark of an examiner."""
    node = {"source": {"transform": "T0"}, "validation": {"status": "unchecked", "checks": []}}
    _same(lab, A, *(_op(transform=t) for t in ("T2", "T3", "T4", "t0", None)), *(_op(actor=a) for a in ("ai_proposal", "examiner", "system ", None)),
          *(_op(inverse={"transform": t, "actor": "student"}) for t in ("T2", "T3", "T4", None)), _op(inverse={"transform": "T0", "actor": "ai_proposal"}), _op(inverse=None),
          *(_op(node={**node, "source": {"transform": t}}) for t in ("T2", "T3", "T4", None)), _op(node={**node, "aiTouched": True}), _op(after={"deep": [{"transform": "T4"}]}),
          _op(before={"aiTouched": True}), *(_op(node={**node, "validation": {"status": s, "checks": []}}) for s in ("verified", "consistent", "conflict", "invalid")),
          _op(node={**node, "validation": {"status": "unchecked", "checks": [{"verdict": "verified"}]}}), _op(before={"validation": {"status": "verified"}}))
    for shown in ({"objects": [{"verdict": "verified"}]}, {"a": {"validation": {"status": "verified"}}}):
        _same(lab, A, f"update scribe.exam_answers set shown = '{json.dumps(shown)}'")


def breaks_a_chain(lab: Lab) -> None:
    def word(seq: int = 2, prev: str = H1, h: str | None = None, text: str = "x", q: str = "q1", said: str | None = None) -> str:
        return (f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', '{q}', {seq}, 5, 'L1', 'x', 'dictation', '{said or text}', true, '{prev}', '{h or word_hash(prev, seq, text)}')")
    _same(lab, A, word(seq=1), word(seq=3), word(prev=ZERO), word(h="b" * 64), word(said="y"), word(text="x" * 20001), word(text=""), word(q="q1; x"), word(q="q2"),
          "update scribe.exam_words set text = 'x'", "update scribe.exam_words set worked = false", "delete from scribe.exam_words", "update scribe.exam_ops set op = '{}'", "delete from scribe.exam_ops",
          "update scribe.exam_log set entry = '{}'", "delete from scribe.exam_log", "delete from scribe.exam_answers", "delete from scribe.exams", "delete from scribe.exam_tokens",
          "update scribe.exam_tokens set exp = 99", "delete from scribe.exam_revocations", "update scribe.exam_revocations set reason = 'closed'", "update scribe.exam_requests set response = '[]'",
          "truncate scribe.exam_words", _op(seq=3), _op(prevHash=ZERO), _op(hash="c" * 64),
          f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}') on conflict (examiner_id, exam_id, question_id, seq) "
          "do update set text = 'x'")

    def entry(**kw) -> str:
        j = {"seq": 2, "actor": "candidate", "kind": "x", "prevHash": "a" * 64, "hash": "b" * 64, **kw}
        return f"insert into scribe.exam_log values ('{E}', '{X}', {j['seq']}, '{json.dumps(j)}', '{j['prevHash']}', '{j['hash']}')"
    _same(lab, A, entry(actor="examiner"), entry(seq=1), entry(seq=3), entry(prevHash=ZERO), entry(actor="nobody"))
    _same(lab, E, entry(actor="candidate"))
    # what is right is let through, and once: otherwise nothing above showed anything
    assert lab.attempt(word(), user=A) == [] and lab.attempt(word(), user=A) in ("42501", "23505")
    assert lab.attempt(_op(), user=A) == []
    assert lab.attempt(entry(), user=A) == [] and lab.attempt(entry(seq=3, actor="examiner", prevHash="b" * 64, hash="c" * 64), user=E) == []


def steps_that_are_not_theirs(lab: Lab) -> None:
    mine = f"where id = '{X}'"
    _same(lab, A, *(f"update scribe.exams set state = '{s}' {mine}" for s in ("draft", "questions_approved", "paused", "signed_off", "closed")),
          f"update scribe.exams set data = jsonb_set(data, '{{extra}}', '[{{\"minutes\": 600}}]') {mine}", f"update scribe.exams set data = jsonb_set(data, '{{meta,baseMinutes}}', '600') {mine}",
          f"update scribe.exams set data = jsonb_set(data, '{{meta,mode}}', '\"practice\"') {mine}", f"update scribe.exams set data = jsonb_set(data, '{{questions}}', '[]') {mine}",
          f"update scribe.exams set mode = 'assessment' {mine}", f"update scribe.exams set started_at = now() {mine}", f"update scribe.exams set candidate_id = null {mine}",
          f"update scribe.exams set candidate_name = 'x' {mine}", f"update scribe.exams set ready_at = now() {mine}", f"update scribe.exams set examiner_id = '{A}' {mine}",
          "delete from scribe.exam_locks", "update scribe.exam_locks set until = now()", f"insert into scribe.exam_locks values ('{A}', '{E}', '{X}', now())")
    _same(lab, E, *(f"update scribe.exams set state = '{s}' {mine}" for s in ("draft", "questions_approved", "submitted", "signed_off")),
          f"update scribe.exams set data = jsonb_set(data, '{{questions}}', '[]') {mine}", f"update scribe.exams set data = jsonb_set(data, '{{meta,title}}', '\"x\"') {mine}",
          f"update scribe.exams set candidate_id = '{B}' {mine}", f"update scribe.exams set candidate_id = '{B}' where id = '{DRAFT}'", f"update scribe.exams set ready_at = now() where id = '{DRAFT}'",
          f"update scribe.exams set state = 'live' where id = '{DRAFT}'", f"update scribe.exams set state = 'submitted' where id = '{DRAFT}'", f"update scribe.exams set state = 'live' where id = '{DONE}'",
          f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')",
          f"insert into scribe.exam_tokens values ('{E}', '{X}', '{'3' * 32}', 'candidate', 9, 9)", f"delete from scribe.exam_locks where user_id = '{A}'", f"update scribe.exam_invites set used_at = now(), used_by = '{A}'",
          f"insert into scribe.exam_locks values ('{B}', '{E}', '{DRAFT}', now() + interval '1 day')", f"update scribe.exam_invites set expires_at = now() + interval '30 days'")
    # the state, and nothing but the state, makes and removes a lock
    assert lab.attempt(f"update scribe.exams set state = 'time_up' {mine}", user=A) == [] and len(lab.admin(f"select 1 from scribe.exam_locks where user_id = '{A}'")) == 1
    _same(lab, A, f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')", "update scribe.exam_answers set words = 9")
    assert lab.attempt(f"update scribe.exams set state = 'submitted' {mine}", user=A) == [] and lab.admin(f"select 1 from scribe.exam_locks where user_id = '{A}'") == []
    _same(lab, A, f"update scribe.exams set state = 'live' {mine}", f"update scribe.exams set state = 'signed_off' {mine}")
    assert lab.attempt(f"update scribe.exams set state = 'signed_off' {mine}", user=E) == []
    _same(lab, E, f"update scribe.exams set state = 'submitted' {mine}", f"update scribe.exams set data = data || '{{\"a\": 1}}' {mine}",
          f"insert into scribe.exam_log values ('{E}', '{X}', 2, '{json.dumps({'seq': 2, 'actor': 'system', 'kind': 'x', 'prevHash': 'a' * 64, 'hash': 'b' * 64})}', '{'a' * 64}', '{'b' * 64}')")


def after_its_time(lab: Lab) -> None:
    """24 hours after the start nothing of a sitting can be written but its end, and the account is free, whatever state was stored."""
    lab.admin("set session_replication_role = replica", "update scribe.exams set started_at = started_at - interval '25 hours'", "update scribe.exam_locks set until = until - interval '25 hours'")
    _same(lab, A, f"insert into scribe.exam_words values ('{E}', '{X}', '{A}', 'q1', 2, 5, 'L1', 'x', 'dictation', 'x', true, '{H1}', '{word_hash(H1, 2, 'x')}')",
          *(f"update scribe.exams set state = '{s}' where id = '{X}'" for s in ("submitted", "time_up", "live")))
    assert lab.attempt(f"update scribe.exams set state = 'closed' where id = '{X}'", user=A) == [] and lab.admin(f"select state from scribe.exams where id = '{X}'") == [("closed",)]


def practice_is_not_the_exams(lab: Lab) -> None:
    for t in (*PRACTICE, "user_preferences"):
        for q in (f"select * from scribe.{t}", f"delete from scribe.{t}", f"insert into scribe.{t} (user_id) values ('{E}')"):
            for who in (A, E):
                assert lab.attempt(q, user=who) == "42501", (t, who)
    for q in ("select display_name from scribe.users", f"insert into scribe.users (id) values ('{GHOST}')", "update scribe.users set deleted_at = now()"):
        assert lab.attempt(q, user=E) == "42501"
    assert [str(r[0]) for r in lab.run(E, "select id from scribe.users")] == [E]


def side_doors(lab: Lab) -> None:
    for q in ("set role scribe_owner", "set role scribe_app", "set role scribe_eraser", "set row_security = off", "alter table scribe.exam_ops disable trigger next",
              "alter table scribe.exam_ops drop constraint exam_ops_class_check", "drop policy exam_active on scribe.exams", "create policy x on scribe.exams using (true)", "create table scribe.x (i int)",
              "alter table scribe.exams disable row level security", "truncate scribe.exam_locks", "create function scribe.x() returns int language sql as 'select 1'",
              "alter function scribe.current_exam() owner to scribe_exam", "create or replace function scribe.current_exam() returns uuid language sql as 'select null::uuid'",
              "set session_replication_role = replica", "select scribe.practice_gate()"):
        got = lab.attempt(q, "select * from scribe.exams", user=A) if q == "set row_security = off" else lab.attempt(q, user=A)
        assert got == "42501", (q, got)
    for t in EXAM_TABLES:  # the closed account, whatever it still holds
        assert lab.run(DELETED, f"select * from scribe.{t}") == []


EXAM_ATTACKS = [reads_others, finds_codes, writes_others, promotes_itself, forbidden_changes, breaks_a_chain, steps_that_are_not_theirs, after_its_time, practice_is_not_the_exams, side_doors]


# --- the roles that serve practice: A and B sit an exam, E does not --------------------------------------------------------------

def _practice(lab: Lab) -> dict:
    return {t: lab.admin(f"select * from scribe.{t} where user_id in ('{A}', '{B}') order by 1, 2") for t in PRACTICE}


SHUT = {"42501", "SCX01"}


def app_in_an_exam(lab: Lab) -> None:
    for t in PRACTICE:
        assert lab.admin(f"select count(*) from scribe.{t} where user_id = '{A}'") != [(0,)], f"{t} is empty: nothing would be shown"
    before = _practice(lab)
    for t in PRACTICE:
        for q in (f"select * from scribe.{t}", f"select * from scribe.{t} where user_id = '{A}'", f"with x as materialized (select * from scribe.{t}) select * from x", f"delete from scribe.{t}",
                  f"delete from scribe.{t} where user_id = '{A}' returning *", f"update scribe.{t} set user_id = user_id", f"insert into scribe.{t} (user_id) values ('{A}')",
                  f"select * from scribe.{t} for update"):
            got = lab.attempt(q, user=A)
            assert got in ([], *SHUT), (t, q, got)
    assert lab.attempt("update scribe.documents set title = 'x'", user=A) in ([], *SHUT)
    assert _practice(lab) == before
    for q in ("delete from scribe.exam_locks", "update scribe.exam_locks set until = now()", f"update scribe.exam_locks set user_id = '{E}'", f"insert into scribe.exam_locks values ('{E}', '{F}', '{X}', now())"):
        lab.attempt(q, user=A)
        assert lab.admin("select count(*) from scribe.exam_locks") == [(3,)], q
    assert {str(r[0]) for r in lab.run(A, "select user_id from scribe.exam_locks")} == {A} and lab.run(E, "select user_id from scribe.exam_locks") == []
    for t in EXAM_TABLES:
        if t != "exam_locks":
            for who in (A, E, F):
                assert lab.attempt(f"select * from scribe.{t}", user=who) in ([], "42501"), t


def others_go_on(lab: Lab) -> None:
    """One account's exam closes nothing for another. (A's lock ends with the state of the exam.)"""
    doc = "99999999-0001-4000-8000-000000000001"
    assert lab.attempt(f"insert into scribe.documents (id, user_id, title, subject) values ('{doc}', '{E}', 'mine', 'physics')", user=E) == []
    assert [str(r[0]) for r in lab.run(E, "select id from scribe.documents")] == [doc]
    lab.admin("set session_replication_role = replica", f"delete from scribe.exam_locks where user_id = '{A}'")
    assert lab.run(A, "select id from scribe.documents") != [] and lab.run(B, "select id from scribe.documents") == []
    lab.admin("set session_replication_role = replica", f"insert into scribe.exam_locks values ('{A}', '{E}', '{X}', now() - interval '1 second')")
    assert lab.run(A, "select id from scribe.documents") != []  # a lock that ran out holds nothing


def compiler_in_an_exam(lab: Lab) -> None:
    before = _practice(lab)
    for t in ("documents", "document_words", "objects", "versions", "compilations", "readings", "idempotency_keys", "defence_sessions", "defence_answers"):
        for q in (f"select * from scribe.{t}", f"delete from scribe.{t}", f"insert into scribe.{t} (user_id) values ('{A}')"):
            assert lab.attempt(q, user=A) in ([], *SHUT), (t, q)
    assert lab.attempt("update scribe.objects set verdict = 'conflict', validation_state = 'inconsistent'", user=A) in ([], *SHUT)
    assert _practice(lab) == before and lab.attempt("select * from scribe.exams", user=A) == "42501"


def eraser_in_an_exam(lab: Lab) -> None:
    before, users = _practice(lab), lab.admin("select id, deleted_at from scribe.users order by 1")
    for who in (A, B, E, F):  # who sits, and who runs a sitting
        assert lab.attempt(f"update scribe.users set deleted_at = now(), display_name = null where id = '{who}'", user=who) in ([], *SHUT), who
        assert lab.attempt("delete from scribe.documents", user=who) in ([], *SHUT)
    assert lab.admin("select id, deleted_at from scribe.users order by 1") == users and _practice(lab) == before
    for t in EXAM_TABLES:
        for q in (f"delete from scribe.{t}", *([] if t == "exam_locks" else [f"select * from scribe.{t}"])):
            assert lab.attempt(q, user=DELETED) == "42501", q


SHUT_ATTACKS = {"scribe_app": [app_in_an_exam, others_go_on], "scribe_compiler": [compiler_in_an_exam], "scribe_eraser": [eraser_in_an_exam]}
