"""Exams of accounts over HTTP, on a real PostgreSQL 16 and a real Node. One database for the file, new accounts per test."""
from __future__ import annotations

import hashlib
import io
import json
import logging
import re
import threading
import zipfile
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import psycopg
import pytest

from app.api_v1 import examiners, limits
from app.api_v1.compiler import HOME, Compiler
from app.api_v1.errors import ApiError
from app.api_v1.exam_routes import Kit
from app.api_v1.exams import NOTICE, NOTICE_VERSION, _changes, code_hash, new_code
from app.api_v1.limits import Limiter, Rule
from app.api_v1.routes import Api
from app.main import app
from app.trust import audit
from app.trust.canonical import canonical
from app.trust.keys import AUDIT, Signer, b64url
from tests import pg
from tests.exam_kit import BY, QUESTIONS, SEED, Exam, Person, examiner
from tests.kit import FakeClock
from tests.kit import Kit as V1
from tests.test_api_v1_compiler import CORRECT, NODE, StandIn
from tests.test_api_v1_documents import EXACT, NOWHERE
from tests.tokens_kit import settings

pytestmark = pytest.mark.skipif(not NODE, reason="Node is not installed: the compiler was NOT tested")
GOLDEN = json.loads((HOME / "exam-golden.json").read_text(encoding="utf-8"))
AMBIGUOUS = "open bracket x plus two close bracket squared divided by x minus one"
PUBLIC = Signer(SEED).public


@pytest.fixture(scope="module")
def db(pg_server):
    it = pg.Db(pg_server, pg_server.clone())
    yield it
    it.drop()


@pytest.fixture(scope="module")
def clock():
    return FakeClock()


@pytest.fixture(scope="module")
def v1(tmp_path_factory):
    return V1(tmp_path_factory.mktemp("trust"))


@pytest.fixture(scope="module")
def api(db, clock, v1):
    made = app.state.api_v1 = Api(settings(database_url=db.app_url, compiler_url=db.compiler_url, eraser_url=db.eraser_url, exam_url=db.exam_url), pool_size=12, provider=StandIn(),
                                  exam_kit=Kit(Signer(SEED), clock, "test"))
    yield made
    made.close()
    app.state.api_v1 = app.state.trust = None


@pytest.fixture
def new(api, db, clock):
    return lambda **kw: Exam(db, clock, **kw)


@pytest.fixture(scope="module")
def worker():
    return Compiler(bundle="exam", wait=60)


class Broken:
    """A compiler that does not answer."""
    engine = "broken"

    def __init__(self, reason="timeout", answer=None):
        self.reason, self.answer = reason, answer

    def run(self, request):
        if self.answer is None:
            raise ApiError("compiler_unavailable", "x", reason=self.reason)
        return self.answer

    def problem(self):
        return None

    def close(self):
        pass


@pytest.fixture
def broken(api, monkeypatch):
    return lambda **kw: monkeypatch.setattr(api, "exam_compiler", Broken(**kw))


def refused(r, status, code, **extra):
    assert (r.status_code, r.json()["code"]) == (status, code), r.text
    assert r.headers["content-type"] == "application/problem+json"
    assert r.json().items() >= extra.items(), r.text
    return r.json()


def by_force(db, *sql):
    """As nobody could through SCRIBE: past the triggers."""
    db.admin("set session_replication_role = replica", *sql, "set session_replication_role = origin")


# --- the whole of it --------------------------------------------------------------------------------------------------------

def test_a_whole_exam(new, db, worker):
    x = new().live()
    r = x.said(CORRECT)
    assert r["worked"] and r["kind"] == "dictation" and len(r["answer"]["objects"]) == 4 and r["changed"] and r["seq"] == 1
    r = x.said("undo", command=True)
    assert r["kind"] == "command" and r["answer"]["objects"] == [] and r["answer"]["can_redo"]
    r = x.said("Scribe, redo")
    assert r["kind"] == "command" and len(r["answer"]["objects"]) == 4
    assert [w["kind"] for w in r["words"]] == ["dictation", "command", "command"] and r["words"][0]["text"] == CORRECT
    x.said("Heading: Wheat. It grew.", q="q2")
    asked = x.c("submit", {"step": "request"}).json()
    assert asked["awaitingSubmitConfirm"] and asked["unanswered"] == [] and x.state() == "live"
    assert x.c("submit", {"step": "confirm"}).json()["state"] == "submitted"
    refused(x.say("too late"), 423, "session_closed", words_kept=True)
    receipt = x.e("sign-off").json()
    assert receipt["ok"] and receipt["problems"] == []
    env = x.ex.good("GET", f"/exams/{x.id}/record")
    assert audit.verify_signed(env, PUBLIC) == [] and audit.verify_signed(receipt["receipt"], PUBLIC) == []
    s = x.ex.good("GET", f"/exams/{x.id}/script")
    b = s["bundle"]
    assert s["problems"] == [] and s["digest"] == env["digest"] and b["status"] == "signed off" and b["questions"][0]["transcript"][0]["text"] == CORRECT
    assert len(b["questions"][0]["answer"]) == 4 and {r["status"] for r in b["questions"][0]["report"]} >= {"stands", "is an undo", "is a redo"} and b["examiner"]["lateAttempts"][0]["text"] == "too late"
    assert all(r["class"] in ("T0", "T1") for q in b["questions"] for r in q["report"]) and "score" not in json.dumps(b) and "grade" not in json.dumps(b).lower()
    # the same script, verified from the record alone, and not from one that was changed
    def typescript(e):
        return worker.run({"op": "script", "signed": json.loads(canonical(e)), "publicKey": b64url(PUBLIC)})
    got = typescript(env)
    assert got["problems"] == [] and got["signature"] is True
    other = b64url(Signer(b"x" * 32).sign(AUDIT, env["digest"].encode()))
    assert typescript({**env, "signature": other})["signature"] is False and typescript({**env, "signature": "x"})["signature"] is False
    got = typescript({**env, "digest": "0" * 64})
    assert got["signature"] is False and got["problems"]
    for change in (lambda r: r["questions"][0]["transcript"][0].update(text="another"), lambda r: r["questions"][0]["ops"][0].update(actor="system"), lambda r: r["session"].pop(3),
                   lambda r: r["paper"]["questions"][0].update(text="other"), lambda r: r["questions"][0]["heads"].update(opCount=1)):
        rec = json.loads(canonical(env["record"]))
        change(rec)
        assert typescript({**env, "record": rec})["problems"], "a changed record must not verify"
        assert audit.verify_signed({**env, "record": rec}, PUBLIC)
    rec = env["record"]
    assert rec["candidate"] == "Roll 7" and x.cand.id not in json.dumps(env) and x.ex.id not in json.dumps(env)
    assert rec["candidateAccount"] == hashlib.sha256(f"scribe-candidate@1\n{x.id}\n{x.cand.id}".encode()).hexdigest()
    assert not any("compiler runs only in the client" in n for n in rec["notEstablished"]) and any("grounding" in n for n in rec["established"])


# --- who may be what -----------------------------------------------------------------------------------------------------------

NEW = {"title": "T", "mode": "scribe", "base_minutes": 5}


def test_nobody_makes_themself_an_examiner(api, db, capsys, monkeypatch):
    p = Person()
    refused(p.at("POST", "/exams", NEW), 403, "policy_forbidden", reason="not_examiner")
    for more in ({"role": "examiner"}, {"examiner": True}, {"examiner_id": p.id}, {"is_examiner": True}):
        refused(p.at("POST", "/exams", {**NEW, **more}), 422, "validation_error")
        assert p.at("PATCH", "/me", {"base_version": 1, "display_name": "x", **more}).status_code == 422
    assert p.good("GET", "/exams")["examiner"] is False
    for url in (db.app_url, db.exam_url, db.compiler_url, db.eraser_url):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            examiners.act(url, "grant", p.id)
    assert examiners.act(db.owner_url, "show", p.id) == "not an examiner"
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", db.owner_url)
    monkeypatch.setenv("SCRIBE_DATABASE_URL", db.app_url)
    assert examiners.main(["grant", p.id]) == 0 and examiners.main(["show", p.id]) == 0 and "is an examiner" in capsys.readouterr().out
    assert p.good("GET", "/exams")["examiner"] is True and p.good("POST", "/exams", NEW)["state"] == "draft"
    assert examiners.main(["grant", str(uuid4())]) == 1 and "sign in once" in capsys.readouterr().out
    for bad in ([], ["grant"], ["grant", "x"], ["make", p.id], ["grant", p.id, "y"]):
        assert examiners.main(bad) == 2
    monkeypatch.setenv("SCRIBE_MIGRATION_DATABASE_URL", db.owner_url.replace(db.srv.owner_password, "hunter2"))
    assert examiners.main(["grant", p.id]) == 1
    assert "hunter2" not in "".join(capsys.readouterr())
    assert examiners.act(db.owner_url, "revoke", p.id) == "not an examiner any more"
    refused(p.at("POST", "/exams", NEW), 403, "policy_forbidden", reason="not_examiner")


def test_an_examiner_whose_grant_is_revoked_can_only_end_what_runs(new, db):
    x, y = new().live(), new().approve().join().ready()
    for e in (x, y):
        examiners.act(db.owner_url, "revoke", e.ex.id)
    for what, body in (("start", {}), ("questions/q1/approve", {}), ("questions/q1/remove", {}), ("questions", {"text": "x", "module": "maths"})):
        refused(y.e(what, body), 403, "policy_forbidden", reason="not_examiner")
    refused(y.ex.at("PATCH", f"/exams/{y.id}/paper", {**BY, "title": "x"}), 403, "policy_forbidden", reason="not_examiner")
    refused(new(ex=examiner(db)).e("invite", {}), 422, "validation_error")  # strict: an invite has no `by`
    assert x.e("pause", {"reason": "fire alarm"}).json()["state"] == "paused" and x.e("resume").json()["state"] == "live"
    x.submit()
    assert x.e("sign-off").json()["ok"]


def test_a_code_is_for_one_account_once(new, db, api):
    x = new().approve()
    made = x.ex.good("POST", f"/exams/{x.id}/invite", {"hours": 1})
    code = made["code"]
    assert re.fullmatch(r"([0-9A-Z]{4}-){3}[0-9A-Z]{4}", code)
    stored = db.admin(f"select code_hash, used_at from scribe.exam_invites where exam_id = '{x.id}'")
    assert stored == [(code_hash(code), None)] and code.replace("-", "") not in str(db.admin("select i::text from scribe.exam_invites i"))
    p, q = Person(), Person()
    unknown = refused(p.at("POST", "/exams/join", {"code": new_code()}), 404, "not_found")
    for bad in ("", "x" * 61):
        refused(p.at("POST", "/exams/join", {"code": bad}), 422, "validation_error")
    for bad in ("x", "0000-0000-0000-0000", code[:-1], code + "0", x.id, "' or '1'='1", "%"):
        assert refused(p.at("POST", "/exams/join", {"code": bad}), 404, "not_found") == unknown
    refused(x.ex.at("POST", "/exams/join", {"code": code}), 403, "policy_forbidden", reason="own_exam")
    assert p.good("POST", "/exams/join", {"code": f"  {code.lower().replace('-', ' ')} "})["id"] == x.id
    assert refused(q.at("POST", "/exams/join", {"code": code}), 404, "not_found") == unknown  # used, unknown and out of time are one answer
    assert p.good("POST", "/exams/join", {"code": code})["id"] == x.id  # the same account again: the first answer was lost
    refused(x.ex.at("POST", f"/exams/{x.id}/invite", {}), 409, "exam_refused", reason="joined")
    assert db.admin(f"select used_by::text from scribe.exam_invites where exam_id = '{x.id}'") == [(p.id,)]
    y = new()
    one, two = (y.ex.good("POST", f"/exams/{y.id}/invite", {})["code"] for _ in range(2))
    assert refused(q.at("POST", "/exams/join", {"code": one}), 404, "not_found") == unknown  # a new code ends the old one
    by_force(db, f"update scribe.exam_invites set expires_at = now() where exam_id = '{y.id}'")
    assert refused(q.at("POST", "/exams/join", {"code": two}), 404, "not_found") == unknown
    z = new()
    last = z.ex.good("POST", f"/exams/{z.id}/invite", {})["code"]
    z.e("close", {"reason": "wrong paper"})
    assert refused(q.at("POST", "/exams/join", {"code": last}), 404, "not_found") == unknown
    for hours in (0, 337, 1.5, "1", True, None):
        refused(y.ex.at("POST", f"/exams/{y.id}/invite", {"hours": hours}), 422, "validation_error")


def test_two_accounts_with_one_code_at_once(new, db):
    x = new()
    code = x.ex.good("POST", f"/exams/{x.id}/invite", {})["code"]
    people = [Person() for _ in range(6)]
    for p in people:
        p.good("GET", "/me")
    with ThreadPoolExecutor(6) as pool:
        got = sorted(r.status_code for r in pool.map(lambda p: p.at("POST", "/exams/join", {"code": code}), people))
    assert got == [200, 404, 404, 404, 404, 404]
    assert db.admin(f"select count(*) from scribe.exams where id = '{x.id}' and candidate_id is not null") == [(1,)]


ROUTES = [(m.upper(), p.removeprefix("/api/v1")) for p, ms in app.openapi()["paths"].items() for m in ms if p.startswith("/api/v1/exams")]
BODIES = {"join": {"code": "0" * 16}, "ready": {"notice_version": NOTICE_VERSION, "understood": True}, "connect": {}, "words": {"text": "x", "client_seq": 1}, "submit": {"step": "request"},
          "integrity": {"kind": "offline"}, "pause": {**BY, "reason": "x"}, "close": {**BY, "reason": "x"}, "extend": {**BY, "reason": "x", "minutes": 5}, "invite": {},
          "questions": {**BY, "text": "x", "module": "maths"}, "paper": {**BY, "title": "x"}}


def call(p: Person, m: str, path: str, sid: str, **kw):
    path = path.replace("{exam}", sid).replace("{question}", "q1")
    body = BODIES.get(path.rpartition("/")[2], BY) if m != "GET" else None
    return p.at(m, path, body, **kw)


OF_EXAM = [(m, p) for m, p in ROUTES if "{exam}" in p]
CANDIDATES = ("ready", "connect", "words", "submit", "integrity")


def test_an_exam_is_not_there_for_anyone_else(new):
    x, stranger, other = new().live(), Person(), new()
    stranger.good("GET", "/me")
    for m, p in OF_EXAM:
        for who in (stranger, other.ex, other.cand):
            refused(call(who, m, p, x.id, token=x.token if p.rpartition("/")[2] in (*CANDIDATES[2:], "{question}") and m != "PATCH" else None), 404, "not_found")
        refused(call(stranger, m, p, NOWHERE), 404, "not_found")
        refused(call(stranger, m, p, x.id.upper()), 404, "not_found")
    assert stranger.good("GET", "/exams")["exams"] == []


def test_each_has_their_own_part(new):
    x = new().approve().join().ready()
    for m, p in OF_EXAM:
        what = p.rpartition("/")[2]
        if what in CANDIDATES or p.endswith("questions/{question}") and m == "GET":
            refused(call(x.ex, m, p, x.id), 403, "policy_forbidden", reason="wrong_role")
        elif what != "{exam}" and p != "/exams/{exam}":
            assert call(x.cand, m, p, x.id).json()["code"] == "policy_forbidden", p
    v = x.cand.good("GET", f"/exams/{x.id}")
    assert "questions" not in v and v["role"] == "candidate" and v["notice"] == NOTICE and QUESTIONS[0]["text"] not in json.dumps(v)
    refused(x.connect().c("questions/q1", verb="GET"), 423, "session_closed")
    assert x.e("start").status_code == 200
    v = x.cand.good("GET", f"/exams/{x.id}")
    assert [q["text"] for q in v["questions"]] == [q["text"] for q in QUESTIONS] and "log" not in v
    e = x.ex.good("GET", f"/exams/{x.id}")
    assert e["check_mark"] == v["check_mark"] and re.fullmatch("[0-9A-F]{8}", v["check_mark"])  # the invigilator compares the two
    for seen in (e, x.ex.good("GET", "/exams"), x.ex.good("GET", f"/exams/{x.id}/log")):
        assert x.cand.id not in json.dumps(seen) and "ann@example.org" not in json.dumps(seen)
    assert x.ex.id not in json.dumps(v)


def test_the_examiner_sees_no_answer_before_it_is_handed_in(new):
    x = new().live()
    x.said("x equals seventeen")
    for path in ("record", "script"):
        refused(x.ex.at("GET", f"/exams/{x.id}/{path}"), 403, "policy_forbidden")
    log = x.ex.good("GET", f"/exams/{x.id}/log")
    assert "seventeen" not in json.dumps(log) and log["problems"] == [] and log["heads"] is None
    refused(x.ex.at("GET", f"/exams/{x.id}/questions/q1"), 403, "policy_forbidden", reason="wrong_role")
    x.submit()
    assert "seventeen" in json.dumps(x.ex.good("GET", f"/exams/{x.id}/record"))


def test_exam_credentials_of_v1_open_nothing_here(new, v1):
    x = new().live()
    s, ex, cand = v1.live()
    try:
        refused(x.say("x", token=cand), 403, "policy_forbidden")
        refused(x.say("x", token=ex), 403, "policy_forbidden")
        refused(x.say("x", **{"X-Scribe-Examiner": "correct horse battery staple"}), 403, "policy_forbidden", reason="exam_credentials")
        refused(x.e("pause", {"reason": "x"}, token=x.token), 403, "policy_forbidden", reason="exam_credentials")
        assert v1.say(s["questions"][0]["document_id"], token=x.token).status_code == 403  # and none of ours there
    finally:
        v1.clock.forward(10 * 3600_000)


# --- the sitting ---------------------------------------------------------------------------------------------------------------

def test_a_token_is_needed_and_the_newest_one_counts(new, clock):
    x = new().live()
    first = x.token
    for token in (None, "", "v1.x.y", first[:-2] + "AA"):
        refused(x.say("x", token=token) if token is not None else x.cand.at("POST", f"/exams/{x.id}/questions/q1/words", BODIES["words"]), 403, "policy_forbidden")
    refused(x.cand.at("POST", f"/exams/{x.id}/connect", {}), 409, "connected_elsewhere")  # the second device, or the page that was closed
    x.connect(take_over=True)
    refused(x.say("from the first device", token=first), 403, "policy_forbidden", reason="token_revoked")
    for what, body in (("submit", {"step": "request"}), ("integrity", {"kind": "offline"})):
        refused(x.c(what, body, token=first), 403, "policy_forbidden", reason="token_revoked")
    refused(x.c("questions/q1", verb="GET", token=first), 403, "policy_forbidden", reason="token_revoked")
    r = x.said("from the second")
    assert [w["text"] for w in r["words"]] == ["from the second"]
    other = new().live()
    refused(x.say("x", token=other.token), 403, "policy_forbidden", reason="token_wrong_session")
    clock.forward(13 * 3600_000)  # of 12
    refused(x.say("x"), 403, "policy_forbidden", reason="token_expired")
    x.connect()
    kinds = [e["data"]["detail"] for e in x.ex.good("GET", f"/exams/{x.id}/log")["session"] if e["kind"] == "online"]
    assert kinds == ["Connected.", "Connected. The connection before this one was ended.", "Connected."]


def test_a_page_that_closed_comes_back_to_the_same_answer(new):
    x = new().live()
    x.said(CORRECT)
    said = x.said(AMBIGUOUS)
    assert said["answer"]["expects"]["kind"] == "question" and said["result"] == "question"
    v = x.cand.good("GET", f"/exams/{x.id}")
    assert v["state"] == "live" and v["connected"] and x.cand.good("GET", "/exams")["sitting"] == x.id
    x.connect(take_over=True)
    got = x.c("questions/q1", verb="GET").json()
    assert got["answer"] == said["answer"] and [w["text"] for w in got["words"]] == [CORRECT, AMBIGUOUS]
    r = x.said("first")  # the question is still the one that was asked
    assert r["kind"] == "answer" and r["answer"]["expects"] is None


def test_the_clock_is_the_servers_and_nothing_submits_itself(new, clock):
    x = new(base_minutes=30).live()  # and ten minutes of compensatory time
    t = x.cand.good("GET", f"/exams/{x.id}")["timing"]
    assert (t["baseMinutes"], t["compensatoryMinutes"], t["totalMs"]) == (30, 10, 40 * 60_000) and "20 minutes for every hour" in t["rule"]
    clock.forward(15 * 60_000)
    assert x.e("pause", {"reason": "fire alarm"}).json()["state"] == "paused"
    refused(x.say("in the pause"), 423, "session_closed", words_kept=True)
    clock.forward(60 * 60_000)
    assert x.e("resume").json()["timing"]["usedMs"] == 15 * 60_000
    clock.forward(25 * 60_000)
    refused(x.say("one second too late"), 423, "session_closed", words_kept=True)
    assert x.state() == "time_up"
    k = str(uuid4())
    for _ in range(2):  # said twice, given once
        r = x.e("extend", {"minutes": 5, "reason": "the alarm again"}, key=k).json()
        assert r["state"] == "live" and r["timing"]["remainingMs"] == 5 * 60_000
    x.said("in the extra time")
    assert x.e("extend", {"minutes": 600, "reason": "x"}).status_code == 200
    refused(x.e("extend", {"minutes": 600, "reason": "x"}), 403, "policy_forbidden")  # 1200 minutes in all
    clock.forward(600 * 60_000)
    clock.forward(6 * 60_000)
    assert x.state() == "time_up"
    log = x.ex.good("GET", f"/exams/{x.id}/log")["session"]
    assert [e["data"]["text"] for e in log if e["kind"] == "late_attempt"] == ["in the pause", "one second too late"]
    assert not any(e["kind"].startswith("submit") for e in log) and sum(e["kind"] == "time_up" for e in log) == 2
    assert x.submit().state() == "submitted"
    assert [w["text"] for w in x.c("questions/q1", verb="GET").json()["words"]] == ["in the extra time"]


def test_words_that_came_in_time_count_however_long_they_are_worked_on(new, clock, api, monkeypatch):
    x = new(base_minutes=30).live()
    clock.forward(40 * 60_000 - 1000)
    real = api.exam_compiler.run

    def slow(request):
        clock.forward(5000)
        return real(request)
    monkeypatch.setattr(api.exam_compiler, "run", slow)
    assert x.said("just in time")["worked"]
    assert x.state() == "time_up" and [w["text"] for w in x.c("questions/q1", verb="GET").json()["words"]] == ["just in time"]


def test_submission_is_two_steps_of_the_candidate_and_other_input_cancels_it(new, clock):
    x = new().live()
    refused(x.c("submit", {"step": "confirm"}), 403, "policy_forbidden")
    assert x.c("submit", {"step": "request"}).json()["unanswered"] == ["1", "2"]
    assert x.c("submit", {"step": "cancel"}).json()["cancelled"]
    x.c("submit", {"step": "request"})
    x.said("one more word")
    refused(x.c("submit", {"step": "confirm"}), 403, "policy_forbidden")
    x.c("submit", {"step": "request"})
    x.e("pause", {"reason": "x"})  # the examiner's pause ends it too
    refused(x.c("submit", {"step": "confirm"}), 403, "policy_forbidden")
    x.e("resume")
    for step in ("", "Confirm", None, 1):
        refused(x.c("submit", {"step": step}), 422, "validation_error")
    x.submit()
    refused(x.c("submit", {"step": "confirm"}), 423, "session_closed")
    refused(x.cand.at("POST", f"/exams/{x.id}/connect", {}), 423, "session_closed")


def test_a_start_needs_a_candidate_who_is_ready_and_everything_approved(new, db):
    x = new()
    refused(x.e("start"), 403, "policy_forbidden")
    x.approve()
    refused(x.e("start"), 409, "exam_refused", reason="candidate_not_ready")
    x.join()
    refused(x.e("start"), 409, "exam_refused", reason="candidate_not_ready")
    for body in ({}, {"notice_version": NOTICE_VERSION}, {"notice_version": NOTICE_VERSION, "understood": False}):
        refused(x.cand.at("POST", f"/exams/{x.id}/ready", body), 422, "validation_error")
    refused(x.cand.at("POST", f"/exams/{x.id}/ready", {"notice_version": "old", "understood": True}), 409, "stale_notice", notice=NOTICE)
    x.ready()
    by_force(db, f"update scribe.exams set ready_at = now() - interval '61 minutes' where id = '{x.id}'")
    refused(x.e("start"), 409, "exam_refused", reason="candidate_not_ready")
    x.ready()
    r = x.ex.at("PATCH", f"/exams/{x.id}/questions/q1", {**BY, "text": "Another."})  # editing revokes the approval
    assert r.json()["state"] == "draft"
    refused(x.e("start"), 403, "policy_forbidden")
    x.e("questions/q1/approve")
    assert x.e("start").json()["state"] == "live"
    refused(x.e("start"), 403, "policy_forbidden")
    refused(x.ex.at("PATCH", f"/exams/{x.id}/paper", {**BY, "title": "Changed"}), 403, "policy_forbidden")


def test_one_sitting_at_a_time(new, db):
    x = new().live()
    y = new(cand=Person()).approve()
    p = x.cand
    code = y.ex.good("POST", f"/exams/{y.id}/invite", {})["code"]
    refused(p.at("POST", "/exams/join", {"code": code}), 404, "not_found")  # nothing but the sitting is there for who sits
    x.submit()
    y.cand = p
    assert p.good("POST", "/exams/join", {"code": code})["id"] == y.id
    z = new(cand=p).approve().join()
    for e in (y, z):
        e.ready()
    with ThreadPoolExecutor(2) as pool:
        got = sorted((r.status_code, r.json().get("reason")) for r in pool.map(lambda e: e.e("start"), (y, z)))
    assert got == [(200, None), (409, "candidate_busy")]
    assert db.admin(f"select count(*) from scribe.exam_locks where user_id = '{p.id}'") == [(1,)]


def test_a_sitting_can_be_closed_without_a_submission_and_ends_by_itself_after_a_day(new, db):
    x = new().live()
    x.said(CORRECT)
    refused(x.e("close", {}), 422, "validation_error")
    v = x.e("close", {"reason": "The candidate fell ill."}).json()
    assert v["state"] == "closed"
    refused(x.say("x"), 423, "session_closed", words_kept=False)
    refused(x.c("submit", {"step": "request"}), 423, "session_closed")
    for what in ("sign-off", "start", "resume"):
        refused(x.e(what), 423, "session_closed")
    env = x.ex.good("GET", f"/exams/{x.id}/record")
    last = env["record"]["session"][-1]
    assert audit.verify_signed(env, PUBLIC) == [] and (last["kind"], last["by"], last["data"]) == ("closed", "Ms Rao", {"reason": "The candidate fell ill.", "from": "live", "submitted": False})
    assert env["record"]["questions"][0]["transcript"][0]["text"] == CORRECT  # the words are there, and are no submission
    refused(x.ex.at("GET", f"/exams/{x.id}/script"), 403, "policy_forbidden")
    x.cand.good("GET", "/documents")
    y = new().live()
    by_force(db, f"update scribe.exams set started_at = started_at - interval '24 hours' where id = '{y.id}'", f"update scribe.exam_locks set until = until - interval '24 hours' where exam_id = '{y.id}'")
    y.cand.good("GET", "/documents")  # whether anyone looks at the exam or not
    refused(y.say("x"), 423, "session_closed")
    assert y.state() == "closed" and y.ex.good("GET", f"/exams/{y.id}/log")["session"][-1]["data"]["submitted"] is False
    assert db.admin(f"select count(*) from scribe.exam_locks where exam_id = '{y.id}'") == [(0,)]
    z = new()
    z.e("close", {"reason": "not needed"})
    refused(z.ex.at("GET", f"/exams/{z.id}/record"), 403, "policy_forbidden")  # it never began


@pytest.mark.parametrize("approved", [False, True], ids=["draft", "questions_approved"])
def test_a_paper_that_was_closed_before_it_started_stays_the_examiners(new, approved):
    x = new().join()
    if approved:
        x.approve()
    assert x.state() == ("questions_approved" if approved else "draft")
    x.connect()
    x.e("close", {"reason": "another day"})
    for path in (f"/exams/{x.id}", "/exams"):
        assert QUESTIONS[0]["text"] not in json.dumps(x.cand.good("GET", path)), path
    assert "questions" not in x.cand.good("GET", f"/exams/{x.id}")
    for token in (None, x.token):
        refused(x.cand.at("GET", f"/exams/{x.id}/questions/q1", token=token), 423, "session_closed")
    for what, body in (("questions/q1/words", BODIES["words"]), ("submit", {"step": "request"}), ("integrity", {"kind": "offline"}), ("connect", {}), ("ready", BODIES["ready"])):
        r = x.c(what, body, **({"token": x.token} if what in ("questions/q1/words", "submit", "integrity") else {"token": None}))
        assert r.status_code in (200, 409, 423) and QUESTIONS[0]["text"] not in r.text, (what, r.text)
    z = zipfile.ZipFile(io.BytesIO(x.cand.at("GET", "/me/data").content))
    assert f"exams/{x.id}.json" not in z.namelist()
    assert [q["text"] for q in x.ex.good("GET", f"/exams/{x.id}")["questions"]] == [q["text"] for q in QUESTIONS]


def test_a_sitting_that_was_closed_still_shows_its_candidate_their_questions(new):
    x = new().live()
    x.said(CORRECT)
    x.e("close", {"reason": "x"})
    assert [q["text"] for q in x.cand.good("GET", f"/exams/{x.id}")["questions"]] == [q["text"] for q in QUESTIONS]
    assert x.cand.good("GET", f"/exams/{x.id}/questions/q1")["words"][0]["text"] == CORRECT


def test_integrity_events_are_five_and_the_notice_says_so(new):
    x = new().live()
    for kind in ("focus_lost", "focus_regained", "offline", "online", "input_source_changed"):
        assert x.c("integrity", {"kind": kind, "detail": "x"}).json() == {"recorded": True}
    for bad in ({"kind": "keystroke"}, {"kind": "screenshot"}, {"kind": "focus_lost", "detail": "x" * 301}, {"kind": "focus_lost", "keys": [1]}, {"kind": "focus_lost", "at": 1}):
        refused(x.c("integrity", bad), 422, "validation_error")
    said = json.dumps(NOTICE)
    assert all(w in said for w in ("No camera", "No keystrokes", "timing of typing", "No screen", "Nothing is submitted for you", "kept"))
    log = json.dumps(x.ex.good("GET", f"/exams/{x.id}/log"))
    assert "127.0.0.1" not in log and "testclient" not in log and "user-agent" not in log.lower()


# --- what is closed, for whom ------------------------------------------------------------------------------------------------------

STAYS = {("GET", "/me"), ("PATCH", "/me"), ("GET", "/me/preferences"), ("PATCH", "/me/preferences"), ("GET", "/ready"), ("POST", "/auth/dev/sign-in"), ("GET", "/defence"), ("GET", "/compiler")}
PRACTICE = [(m.upper(), p.removeprefix("/api/v1")) for p, ms in app.openapi()["paths"].items() for m in ms
            if p.startswith("/api/v1") and not p.startswith("/api/v1/exams") and (m.upper(), p.removeprefix("/api/v1")) not in STAYS]
ANY = {"base_version": 1, "title": "x", "subject": "physics", "text": "x", "language": "en", "kind": "paragraph", "payload": {"text": "x"}, "order": [NOWHERE], "on": True, "answer": 1, "command": "undo",
       "question": "q", "granted": False, "delete": False, "label": "x", "from_node": NOWHERE, "to_node": NOWHERE[:-1] + "8", "confirm": "erase my account", "data_exported": True, "format": "docx", "decision": "accept"}


def bodies(p: Person, m: str, path: str):
    """A body this endpoint takes: the fields it does not know are taken out again."""
    body = dict(ANY)
    for _ in range(12):
        r = p.at(m, path, body)
        if r.status_code != 422 or r.json()["code"] != "validation_error":
            return r
        errors = r.json().get("errors", [])
        extra = [e["loc"][1] for e in errors if e["type"] == "extra_forbidden"]
        missing = [e["loc"][1] for e in errors if e["type"] == "missing"]
        wrong = [e["loc"][1] for e in errors if e["type"] not in ("extra_forbidden", "missing") and len(e["loc"]) > 1]
        if not extra and not missing and not wrong:
            return r
        for f in extra:
            body.pop(f, None)
        for f in missing:
            body[f] = {"node_id": NOWHERE, "document_id": NOWHERE, "other": NOWHERE[:-1] + "8", "other_version": 1, "number": 1, "ids": [NOWHERE], "send_to_ai": True, "notice": True, "send": True, "consent": True, "answer": "x", "order": [], "kind": "related" if "edges" in path else "dictation",
                       "version": 1, "format": "txt", "granted": False}.get(f, "x")
        for f in wrong:  # out, and if it must be there, another one
            body.pop(f, None)
    return r


def test_everything_else_is_closed_to_who_sits_and_to_nobody_else(new, db, api):
    x = new(cand=Person())
    p = x.cand
    doc = p.good("POST", "/documents", {"title": "Motion", "subject": "mathematics", "words": CORRECT})
    obj = p.good("POST", f"/documents/{doc['id']}/objects", {"base_version": doc["version"], "kind": "paragraph", "payload": {"text": "note"}})
    ids = {"{doc}": doc["id"], "{obj}": obj["object_id"], "{number}": "1", "{tid}": "x", "{session}": NOWHERE, "{node}": NOWHERE, "{edge}": NOWHERE, "{evidence}": NOWHERE}

    def paths():
        for m, path in PRACTICE:
            for a, b in ids.items():
                path = path.replace(a, b)
            assert "{" not in path, path
            yield m, path
    x.live()
    kept = [db.admin(f"select * from scribe.{t} where user_id = '{p.id}' order by 1, 2") for t in ("documents", "objects", "document_words", "versions")]
    asked = len(api.provider.asked)
    for m, path in paths():
        r = p.at(m, path) if m in ("GET", "DELETE") else bodies(p, m, path)
        if m == "DELETE" and r.status_code == 422:
            r = p.at(m, path + "?base_version=1")
        assert (r.status_code, r.json()["code"]) == (403, "exam_in_progress"), (m, path, r.text)
        assert doc["id"] not in r.text
    assert len(api.provider.asked) == asked
    for m, path in (("GET", "/me"), ("GET", "/me/preferences"), ("GET", "/exams")):
        p.good(m, path)
    p.good("PATCH", "/me/preferences", {"base_version": p.good("GET", "/me/preferences")["version"], "larger_text": True})  # what one needs to sit it stays
    other = Person()  # nobody else notices, and neither does the examiner
    other.good("POST", "/documents", {"title": "x", "subject": "physics"})
    other.good("GET", "/me/knowledge")
    x.ex.good("GET", "/documents")
    x.e("pause", {"reason": "x"})
    refused(p.at("GET", "/documents"), 403, "exam_in_progress")
    x.e("resume")
    x.clock.forward(5 * 3600_000)
    assert x.state() == "time_up"
    refused(p.at("GET", f"/documents/{doc['id']}"), 403, "exam_in_progress")  # time could still be added
    assert [db.admin(f"select * from scribe.{t} where user_id = '{p.id}' order by 1, 2") for t in ("documents", "objects", "document_words", "versions")] == kept
    x.submit()
    assert p.good("GET", f"/documents/{doc['id']}")["title"] == "Motion"
    p.good("GET", "/me/knowledge")


def test_who_sits_cannot_look_into_exams_they_run(new, db):
    p = examiner(db)
    mine = Exam(db, new().clock, ex=p)
    x = new(cand=p).live()
    refused(p.at("GET", f"/exams/{mine.id}"), 404, "not_found")
    assert [e["id"] for e in p.good("GET", "/exams")["exams"]] == [x.id]
    assert p.at("POST", "/exams", NEW).status_code == 403
    x.submit()
    assert p.good("GET", f"/exams/{mine.id}")["state"] == "draft"


def test_a_write_that_is_worked_on_when_the_sitting_starts_is_refused(new, api, monkeypatch):
    """The compiler's first transaction is before the start and its second after it."""
    x = new().approve().join().ready()
    p = x.cand
    d = p.good("POST", "/documents", {"title": "x", "subject": "mathematics", "words": CORRECT})
    real = api.compiler.run

    def meanwhile(request):
        assert x.e("start").status_code == 200
        return real(request)
    monkeypatch.setattr(api.compiler, "run", meanwhile)
    refused(p.at("POST", f"/documents/{d['id']}/compile", {"base_version": d["version"]}), 403, "exam_in_progress")
    x.e("close", {"reason": "x"})
    assert p.good("GET", f"/documents/{d['id']}")["objects"] == []


def test_an_account_is_not_closed_in_a_sitting_and_its_record_survives_it(new, db):
    x = new().live()
    x.said(CORRECT)
    close = {"base_version": 1, "confirm": "erase my account", "data_exported": True}
    for who in (x.cand, x.ex):
        refused(who.at("POST", "/me/close", close), 403, "exam_in_progress")
    assert db.admin(f"select count(*) from scribe.users where id in ('{x.cand.id}', '{x.ex.id}') and deleted_at is null") == [(2,)]
    x.submit()
    out = x.cand.good("POST", "/me/close", {**close, "base_version": x.cand.good("GET", "/me")["version"]})
    assert out["closed"] and any("record of every exam" in k for k in out["kept"])
    refused(x.cand.at("GET", f"/exams/{x.id}"), 404, "not_found")
    assert x.e("sign-off").json()["ok"]
    env = x.ex.good("GET", f"/exams/{x.id}/record")
    assert audit.verify_signed(env, PUBLIC) == [] and env["record"]["questions"][0]["transcript"][0]["text"] == CORRECT
    x.ex.good("POST", "/me/close", {**close, "base_version": x.ex.good("GET", "/me")["version"]})
    refused(x.ex.at("GET", f"/exams/{x.id}/record"), 404, "not_found")
    assert db.admin(f"select count(*) from scribe.exam_words where exam_id = '{x.id}'") == [(1,)]
    y = new().approve().join().ready()
    y.cand.good("POST", "/me/close", {**close, "base_version": y.cand.good("GET", "/me")["version"]})
    refused(y.cand.at("POST", "/exams/join", {"code": new_code()}), 403, "account_closed")


def test_the_data_a_user_gets_has_their_exams_and_nobody_elses(new, db):
    x = new().live()
    x.said(CORRECT)
    x.submit()

    def data(p: Person) -> dict:
        r = p.at("GET", "/me/data")
        z = zipfile.ZipFile(io.BytesIO(r.content))
        return {n: json.loads(z.read(n)) for n in z.namelist()}
    mine, theirs = data(x.cand), data(x.ex)
    e = mine[f"exams/{x.id}.json"]
    assert e["exam"]["role"] == "candidate" and e["exam_words"][0]["text"] == CORRECT and len(e["exam_ops"]) == 4 and e["exam_log"] and e["exam_tokens"] and e["exam_invites"] == []
    assert x.ex.id not in json.dumps(mine)
    e = theirs[f"exams/{x.id}.json"]
    assert e["exam"]["role"] == "examiner" and e["exam"]["data"]["questions"] and e["exam_words"] == e["exam_ops"] == e["exam_answers"] == [] and e["exam_invites"]
    assert CORRECT not in json.dumps(theirs) and x.cand.id not in json.dumps(theirs) and theirs["exams/account.json"]["examiners"]
    y = new().approve().join()  # not started: the paper is not the candidate's yet
    assert f"exams/{y.id}.json" not in data(y.cand)
    assert [n for n in data(Person()) if n.startswith("exams/")] == ["exams/account.json"]


# --- words, and what is made of them --------------------------------------------------------------------------------------------------

def test_words_are_kept_exactly_and_their_hash_is_the_databases_too(new, db, broken):
    x = new().live()
    broken()
    exact = [w for w in EXACT if w.strip()]
    for w in exact:
        x.said(w, q="q2")
    assert [r[0] for r in db.admin(f"select text from scribe.exam_words where exam_id = '{x.id}' order by seq")] == exact
    assert [w["text"] for w in x.c("questions/q2", verb="GET").json()["words"]] == exact
    x.submit()
    assert audit.verify_signed(x.ex.good("GET", f"/exams/{x.id}/record"), PUBLIC) == []


def test_every_character_that_json_escapes(new, db, broken):
    x = new().live()
    broken()
    words = "".join(map(chr, range(1, 0x20))) + "\"\\/\x7f  ﻿퟿\U0010ffff x"
    assert x.say(words).status_code == 200
    assert db.admin(f"select text from scribe.exam_words where exam_id = '{x.id}'") == [(words,)]


def test_words_are_never_lost_when_the_compiler_fails(new, broken, api, monkeypatch, db):
    x = new().live()
    x.said(CORRECT)
    for reason in ("timeout", "crashed", "bad_output"):
        broken(reason=reason)
        r = x.said(f"after a {reason}")
        assert not r["worked"] and r["code"] == "not_worked_on" and r["reason"] == reason and "kept" in r["say"] and len(r["answer"]["objects"]) == 4
    for answer in ({}, [], {"kind": "x"}, {"kind": "dictation", "say": "x", "ops": [], "shown": {}, "withheld": [1]}, {"kind": "dictation", "say": "\x00", "ops": [], "shown": {}, "withheld": []},
                   {"kind": "dictation", "say": "x", "ops": [], "shown": {}, "withheld": []}):  # the last: the stored changes are missing
        broken(answer=answer)
        assert not x.said("again")["worked"]
    monkeypatch.undo()
    r = x.said("Scribe, undo")  # and it goes on from what it had worked on
    assert r["worked"] and r["answer"]["objects"] == []
    assert [w["worked"] for w in r["words"]] == [True] + [False] * 9 + [True] and r["words"][1]["text"] == "after a timeout"
    x.submit()
    rec = x.ex.good("GET", f"/exams/{x.id}/record")
    assert rec["record"]["questions"][0]["notWorkedOn"] == list(range(2, 11)) and audit.verify_signed(rec, PUBLIC) == []
    assert x.ex.good("GET", f"/exams/{x.id}/script")["problems"] == []


def test_a_change_the_gate_does_not_know_is_not_taken(new, broken, worker):
    """Were the worker to answer more than it may, its words are kept and nothing else of it."""
    x = new().live()
    asked = {"op": "answer", "answer": {"module": "maths", "mode": "scribe", "words": [], "next": {"text": CORRECT, "command": False, "layer": "L1", "source": "keyboard text"}}}
    good = worker.run(asked)

    def bad(change):
        out = json.loads(json.dumps(good))
        change(out["ops"])
        return out
    changes = [lambda o: o[0].update(transform="T4"), lambda o: o[0].update(transform="T3"), lambda o: o[0].update(transform="T2"), lambda o: o[0].update(actor="ai_proposal"),
               lambda o: o[0].update(actor="examiner"), lambda o: o[0]["node"]["source"].update(transform="T4"), lambda o: o[0]["node"].update(aiTouched=True),
               lambda o: o[0]["node"]["source"].update(utterances=[]), lambda o: o[0]["node"]["source"].update(utterances=[{"id": 99, "span": [0, 1]}]),
               lambda o: o[0]["node"].update(claims=["x"]), lambda o: o[0]["node"].update(validation={"status": "verified", "checks": []}), lambda o: o[0].update(seq=7), lambda o: o.reverse(),
               lambda o: o[1].update(group=9), lambda o: o[0].update(inverse={}), lambda o: o.append({"kind": "delete"}), lambda o: o.append(7)]
    for n, change in enumerate(changes, 1):
        broken(answer=bad(change))
        r = x.said(CORRECT)
        assert (r["worked"], r.get("reason"), r["answer"]["objects"], r["seq"]) == (False, "not_the_same", [], n), n
    assert _changes(good["ops"], [], [{"text": CORRECT, "seq": 1}], "scribe", 1)


def test_no_tutoring_no_feedback_no_algebra(new):
    x = new(mode="assessment", questions=[{"text": "a", "module": m} for m in ("maths", "physics", "music", "code", "writing")]).live()
    x.said("Integrate x e to the x dx. By parts, u equals x, dv equals e to the x dx. Equals x e to the x plus e to the x plus c")  # wrong, and nobody says so
    got = x.c("questions/q1", verb="GET").json()
    assert not re.search(r"verdict|verified|conflict|consistent|invalid|incorrect|wrong", json.dumps(got["answer"]).lower())
    for q, text in (("q1", "take e to the x common"), ("q1", "check my work"), ("q2", "Start oral defence"), ("q4", "Run the tests"), ("q5", "polish my answer"), ("q5", "Make it a 150-word exam answer"),
                    ("q1", "ask Claude to read it"), ("q1", "solve it"), ("q3", "complete the line")):
        r = x.said(text, q=q, command=True)
        assert not r["ok"] and not r["changed"], text
    for q, text in (("q1", "ask Claude to read it"), ("q2", "Start oral defence"), ("q4", "Run the tests"), ("q5", "polish my answer")):
        assert x.said(text, q=q, command=True)["code"] == "policy_forbidden" or q == "q1", text


@pytest.mark.parametrize("d", GOLDEN["documents"], ids=lambda d: d["id"])
def test_the_exam_steps_of_the_demo_are_as_the_engine_driven_directly(worker, d):
    """The 12 steps in an exam mode that golden.json leaves out. The worker's engine is locked, as in a sitting; the page's demo is not."""
    words, at = [], lambda nodes: {o["target"]: i for i, o in enumerate(nodes)}
    for n, step in enumerate(d["steps"], 1):
        r = worker.run({"op": "answer", "answer": {"module": d["module"], "mode": d["mode"], "words": words,
                                                   "next": {"text": step["text"], "command": step["command"], "layer": "L1", "source": "keyboard text"}}})
        assert (r["say"], r["ok"], r["kind"], r.get("code")) == (step["say"], step["ok"], step["ledger"], step["code"])
        assert [[o["kind"], o["transform"], o["actor"], o["group"]] for o in r["ops"]] == step["ops"]
        nodes: dict = {}
        for o in r["ops"]:  # the document that the changes make
            if o["kind"] == "insert":
                nodes[o["target"]] = dict(o["node"])
            elif o["kind"] == "delete":
                del nodes[o["target"]]
            elif o["kind"] == "replace_subtree":
                nodes[o["target"]]["payload"] = o["after"]
            elif o["kind"] == "set_attr":
                nodes[o["target"]][o["attr"]] = o.get("after")
            else:
                nodes[o["target"]]["order"] = o["after"]
        made = sorted(nodes.values(), key=lambda x: x["order"])
        place = {x["id"]: i for i, x in enumerate(made)}
        shape = [{k: v for k, v in {"type": x["type"], "parent": x["parent"] and place[x["parent"]], "role": x.get("role"), "spoken_names": x["spoken_names"], "payload": x["payload"], "source": x["source"],
                                    "derived_from": [place.get(i) for i in x["derived_from"]], "confidence": x["confidence"], "lang": x.get("lang")}.items() if v is not None or k == "parent"} for x in made]
        assert canonical(shape) == canonical(step["nodes"]), n
        assert r["withheld"] == []
        words.append({"seq": n, "text": step["text"], "kind": r["kind"], "layer": "L1", "source": "keyboard text", "worked": True})
    assert sum(len(x["steps"]) for x in GOLDEN["documents"]) == 12 and {x["mode"] for x in GOLDEN["documents"]} == {"scribe"}


def test_the_worker_gives_the_same_ids_again_and_notices_other_words(worker):
    def ask(words, text, command=False):
        return worker.run({"op": "answer", "answer": {"module": "code", "mode": "assessment", "words": words, "next": {"text": text, "command": command, "layer": "L2", "source": "microphone"}}})
    text = next(s["text"] for d in GOLDEN["documents"] if d["module"] == "code" for s in d["steps"] if not s["command"])
    one, two = ask([], text), ask([], text)
    assert one == two
    entry = {"seq": 1, "text": text, "kind": "dictation", "layer": "L2", "source": "microphone", "worked": True}
    three = ask([entry], "undo", True)
    assert canonical(three["ops"][:len(one["ops"])]) == canonical(one["ops"]) and len(three["ops"]) == 2 * len(one["ops"])
    for wrong in ({**entry, "kind": "answer"}, {**entry, "seq": 2}):
        with pytest.raises(ApiError):
            ask([wrong], "undo", True)
    assert ask([{**entry, "worked": False}], "undo", True)["ops"] == []


def test_the_bundle_is_built_from_the_sources(worker):
    manifest = json.loads((HOME / "manifest.json").read_text(encoding="utf-8"))
    root = HOME.parent.parent

    def digest(files):
        return hashlib.sha256("".join(f"{f}\n{(root / f).read_text(encoding='utf-8')}\n" for f in files).encode()).hexdigest()
    assert digest(manifest["exam_sources"]) == manifest["exam_source_hash"] == worker.engine and worker.problem() is None
    assert hashlib.sha256((HOME / "exam-golden.json").read_text(encoding="utf-8").encode()).hexdigest() == manifest["exam_golden_sha256"]
    assert "web/src/core/exam/bundle.ts" in manifest["exam_sources"] and "web/src/core/air/grounding.ts" in manifest["exam_sources"]
    text = (HOME / "exam.generated.mjs").read_text(encoding="utf-8")
    assert not re.search(r"\bfetch\(|\brequire\(|^import |\beval\(", text, re.M)


def test_words_are_idempotent_and_come_one_after_another(new, db):
    x = new().live()
    one = x.said("x equals 1", seq=7)
    again = x.said("x equals 1", seq=7)
    assert again["replayed"] and again["seq"] == one["seq"] and len(again["words"]) == 1
    refused(x.say("other words", seq=7), 422, "validation_error")
    assert x.said("y equals 2", q="q2", seq=7)["seq"] == 1  # another answer counts for itself
    with ThreadPoolExecutor(4) as pool:
        got = [r for r in pool.map(lambda i: x.say(f"z equals {i}", seq=100 + i), range(4))]
    assert {r.status_code for r in got} <= {200, 503}
    done = [r.json() for r in got if r.status_code == 200]
    words = x.c("questions/q1", verb="GET").json()["words"]
    assert [w["seq"] for w in words] == list(range(1, len(words) + 1)) and len(words) == 1 + len(done) and all(w["worked"] for w in words)
    for i, r in enumerate(got):  # who was told to send it again does so, and nothing is there twice
        x.said(f"z equals {i}", seq=100 + i)
    assert len(x.c("questions/q1", verb="GET").json()["words"]) == 5
    x.submit()
    assert x.ex.good("GET", f"/exams/{x.id}/script")["problems"] == []


def test_submitting_while_words_are_worked_on(new, api, monkeypatch):
    x = new().live()
    real = api.exam_compiler.run
    started, go = threading.Event(), threading.Event()

    def slow(request):
        if request["op"] == "answer":
            started.set()
            go.wait(20)
        return real(request)
    monkeypatch.setattr(api.exam_compiler, "run", slow)
    with ThreadPoolExecutor(1) as pool:
        late = pool.submit(x.say, "on its way")
        assert started.wait(20)
        x.submit()
        go.set()
        refused(late.result(30), 423, "session_closed", words_kept=True)
    log = x.ex.good("GET", f"/exams/{x.id}/log")
    assert [e["data"]["text"] for e in log["session"] if e["kind"] == "late_attempt"] == ["on its way"] and log["problems"] == []
    assert x.e("sign-off").json()["ok"]


def test_a_full_answer_keeps_words_outside_it(new, monkeypatch, broken):
    x = new().live()
    broken()
    monkeypatch.setattr("app.api_v1.exams.MAX_ENTRIES", 1)
    x.said("one")
    refused(x.say("two"), 413, "payload_too_large", words_kept=True)
    assert [e["data"]["text"] for e in x.ex.good("GET", f"/exams/{x.id}/log")["session"] if e["kind"] == "late_attempt"] == ["two"]


# --- the record ---------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("sql", ["update scribe.exam_words set text = 'better' where exam_id = '{}' and seq = 1", "delete from scribe.exam_words where exam_id = '{}'",
                                 "update scribe.exam_ops set op = jsonb_set(op, '{{label}}', '\"x\"') where exam_id = '{}' and seq = 2",
                                 "update scribe.exam_log set entry = jsonb_set(entry, '{{data}}', '{{}}') where exam_id = '{}' and seq = 4",
                                 "delete from scribe.exam_log where exam_id = '{}' and seq = 5"])
def test_what_was_changed_behind_the_server_is_not_signed_off(new, db, sql):
    x = new().live()
    x.said(CORRECT)
    x.submit()
    by_force(db, sql.format(x.id))
    r = x.e("sign-off").json()
    assert r["ok"] is False and r["problems"]
    assert x.state() == "submitted" and audit.verify_signed(x.ex.good("GET", f"/exams/{x.id}/record"), PUBLIC) != []
    assert x.ex.good("GET", f"/exams/{x.id}/script")["problems"]


def test_withheld_objects_are_left_out_and_reported(new, api, monkeypatch):
    """The engine withholds nothing in an exam that it let in itself; what it would say is carried through all the same."""
    x = new().live()
    real = api.exam_compiler.run

    def some(request):
        out = real(request)
        if request["op"] == "answer":
            out["withheld"] = [out["ops"][-1]["target"]]
        return out
    monkeypatch.setattr(api.exam_compiler, "run", some)
    assert x.said(CORRECT)["withheld"] == 1
    x.submit()
    assert x.e("sign-off").json()["ok"]
    s = x.ex.good("GET", f"/exams/{x.id}/script")
    assert s["problems"] == [] and len(s["bundle"]["questions"][0]["answer"]) == 3 and s["bundle"]["examiner"]["withheld"] == [{"id": "q1", "number": "1", "count": 1}]


def test_without_a_signing_key_there_is_no_exam(new, api, monkeypatch, clock):
    x = new().approve().join().ready()
    monkeypatch.setattr(api, "exam_kit", Kit(None, clock, "test"))
    refused(x.ex.at("POST", "/exams", NEW), 403, "policy_forbidden", reason="no_signing_key")
    refused(x.e("start"), 403, "policy_forbidden", reason="no_signing_key")
    refused(x.cand.at("POST", f"/exams/{x.id}/connect", {}), 403, "policy_forbidden", reason="no_signing_key")


def test_the_key_is_shown_and_is_the_one_that_signs(new):
    x = new()
    k = x.cand.good("GET", "/exams/key")
    assert k["kid"] == Signer(SEED).kid and k["alg"] == "Ed25519"


# --- the edges of the API --------------------------------------------------------------------------------------------------------------

def test_creating_is_idempotent_and_strict(new, db):
    p = examiner(db)
    k = str(uuid4())
    body = {**NEW, "questions": QUESTIONS}
    r1, r2 = p.at("POST", "/exams", body, key=k), p.at("POST", "/exams", body, key=k)
    assert (r1.status_code, r2.status_code) == (201, 200) and r1.json()["id"] == r2.json()["id"]
    refused(p.at("POST", "/exams", {**body, "title": "Other"}, key=k), 409, "idempotency_key_reused")
    refused(p.at("POST", "/exams", body, key=None), 422, "validation_error")
    for bad in ({"mode": "practice"}, {"mode": "Scribe"}, {"base_minutes": 0}, {"base_minutes": 601}, {"base_minutes": "60"}, {"base_minutes": True}, {"base_minutes": None}, {"title": " "}, {"title": "a\nb"},
                {"compensatory_minutes": -1}, {"questions": [{"text": "x"}]}, {"questions": [{"text": "x", "module": "law"}]}, {"questions": [{"text": "x", "module": "maths", "marks": -1}]},
                {"questions": [{"text": "x", "module": "maths", "id": "q9"}]}, {"questions": [{"text": "x", "module": "maths"}] * 51},
                {"candidate": "x" * 201}, {"candidate_id": p.id}, {"state": "live"}, {"examinerToken": "x"}, {"questions": [{"text": "a\x00", "module": "maths"}]}):
        refused(p.at("POST", "/exams", {**NEW, **bad}), 422, "validation_error")
    assert db.admin(f"select count(*) from scribe.exams where examiner_id = '{p.id}'") == [(1,)]
    x = new()
    k = str(uuid4())
    for _ in range(2):
        q = x.e("questions", {"text": "Third", "module": "physics"}, key=k).json()
        assert q["question_id"] == "q3" and len(q["questions"]) == 3
    refused(x.e("questions", {"text": "Other", "module": "physics"}, key=k), 422, "validation_error")
    refused(x.e("questions", {"text": "x", "module": "maths", "number": "1"}), 403, "policy_forbidden")
    assert x.ex.at("PATCH", f"/exams/{x.id}/paper", {**BY, "compensatory_minutes": 7}).json()["timing"]["compensatoryMinutes"] == 7
    assert x.ex.at("PATCH", f"/exams/{x.id}/paper", {**BY, "compensatory_minutes": None}).json()["timing"]["compensatoryMinutes"] == 20
    refused(x.ex.at("PATCH", f"/exams/{x.id}/paper", {**BY, "mode": "assessment"}), 422, "validation_error")  # the mode is fixed when the exam is made
    assert len(x.e("questions/q3/remove").json()["questions"]) == 2
    for bad in ({"text": "x" * 20001}, {"text": ""}, {"text": "  \n"}, {"text": "\x00"}, {"client_seq": 0}, {"client_seq": "1"}, {"as_command": "yes"}, {"input_layer": "L5"},
                {"input_source": ""}, {"kind": "answer"}, {"ops": []}, {"mode": "practice"}):
        refused(x.cand.at("POST", f"/exams/{x.id}/questions/q1/words", {"text": "x", "client_seq": 1, **bad}, token="x"), 422, "validation_error")


def test_questions_that_are_not_there(new):
    x = new().live()
    for q in ("q9", "Q1", "q1 ", "1", "constructor"):
        assert x.c(f"questions/{q}", verb="GET").status_code == 404 and x.c(f"questions/{q}/words", BODIES["words"]).status_code == 404


def test_no_words_in_the_logs(new, caplog, broken, db):
    caplog.set_level(logging.DEBUG)
    x = new(title="Secret title", questions=[{"text": "secret question", "module": "maths"}]).live()
    x.said("my secret answer")
    broken(reason="crashed")
    x.said("my secret answer")
    x.say("my secret answer", token="v1.secret.token")
    x.c("integrity", {"kind": "offline", "detail": "my secret detail"})
    text = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith(("scribe", "app")))
    assert "secret" not in text.lower() and x.id not in text


def test_too_many_codes_and_too_many_words(new, api):
    x = new().live()
    api.limiter = Limiter({**limits.RULES, "join": Rule(2, 600, 40), "exam_words": Rule(1, 60, 9)})
    try:
        p = Person()
        assert [p.at("POST", "/exams/join", {"code": new_code()}).status_code for _ in range(3)] == [404, 404, 429]
        assert x.say("x equals 1").status_code == 200
        refused(x.say("y equals 2"), 429, "rate_limited", kind="exam_words")
        x.submit()  # nothing stands in the way of handing in
    finally:
        api.limiter = None


def test_where_exams_are_not_configured(api, db, monkeypatch):
    monkeypatch.setattr(api, "_exam_db", None)
    p = Person()
    s = p.good("GET", "/exams")
    assert (s["available"], s["reason"], s["examiner"], s["exams"]) == (False, "not_configured", False, [])
    refused(p.at("GET", f"/exams/{NOWHERE}"), 503, "exams_unavailable")
    refused(p.at("POST", "/exams", NEW), 503, "exams_unavailable")
    z = zipfile.ZipFile(io.BytesIO(p.at("GET", "/me/data").content))
    assert "not configured" in json.loads(z.read("about.json"))["exams"] and not any(n.startswith("exams/") for n in z.namelist())


def test_a_sitting_of_v1_still_closes_what_it_closed(new, v1):
    """It has no account, so it cannot be narrowed to one (docs/m12-plan.md). An account's sitting closes nothing of /v1 or of others."""
    x = new().live()
    v1.svc.require_no_exam(None, type("A", (), {"policy": [], "examiner": [], "document": []})())
    assert Person().at("GET", f"/defence/{NOWHERE}").status_code == 404
    v1.live()
    try:
        refused(Person().at("GET", f"/defence/{NOWHERE}"), 403, "policy_forbidden", reason="sitting_open")
        assert x.said("x equals 1")["worked"]
    finally:
        v1.clock.forward(10 * 3600_000)
