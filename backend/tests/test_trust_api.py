from __future__ import annotations

import copy
import logging
import sqlite3
import threading

import pytest

from app.main import app
from app.trust import audit
from app.trust.exam import ExamSession
from app.trust.keys import Signer
from app.trust.service import Service
from app.trust.verify import Verifier

from .kit import BY, SECRET, Kit, insert, node, refused
from .test_verify import SLOW


@pytest.fixture
def kit(tmp_path):
    yield Kit(tmp_path)
    app.state.trust = None


x = {"k": "sym", "name": "x"}
INTEGRAL_OK = {"check": "derivative_equals_integrand", "variable": "x", "result": {"k": "pow", "base": x, "exp": {"k": "num", "v": 2}},
               "integrand": {"k": "mul", "args": [{"k": "num", "v": 2}, x]}}


# --- reading requests ---------------------------------------------------------------------------------

@pytest.mark.parametrize("raw,ctype", [
    (b"{", "application/json"), (b"", "application/json"), (b"[]", "application/json"), (b"null", "application/json"), (b'{"mode":"practice","mode":"scribe"}', "application/json"),
    (b'{"mode":NaN}', "application/json"), (b"[" * 50_000, "application/json"), (b'{"a":' * 200 + b"1" + b"}" * 200, "application/json"), (b"\xff\xfe", "application/json"),
    (b'{"mode":"practice"}', "text/plain"), (b'{"mode":"practice"}', ""), (b'{"mode":"practice","x":1}', "application/json"), (b'{"mode":["practice"]}', "application/json"),
])
def test_malformed_bodies(kit, raw, ctype):
    r = kit.http.post("/v1/documents", content=raw, headers={"content-type": ctype} if ctype else {})
    refused(r, 422, "validation_error")


def test_body_limit_is_smaller_than_for_exports(kit):
    r = kit.http.post("/v1/documents", content=b" " * (1024 * 1024 + 1), headers={"content-type": "application/json"})
    refused(r, 413, "payload_too_large")


def test_errors_survive_lone_surrogates(kit):
    s = kit.session()
    r = kit.post(f"/exam-sessions/{s['id']}/questions", {**BY, "text": "t", "module": "\ud83d"}, token=s["examiner_token"])
    refused(r, 403, "policy_forbidden")


def test_unknown_ids_and_methods(kit):
    refused(kit.get("/documents/d_nope"), 404, "not_found")
    refused(kit.get("/exam-sessions/s_nope", token="x"), 404, "not_found")
    refused(kit.req("DELETE", "/documents/d_nope"), 405, "method_not_allowed")


def test_health_shape_is_unchanged(kit):
    h = kit.get("/health").json()
    assert h["status"] == "ok" and isinstance(h["pandoc"]["version"], str) and "api_version" in h["pandoc"] and isinstance(h["typst"], dict)


# --- practice documents -------------------------------------------------------------------------------

def test_exam_documents_cannot_be_made_directly(kit):
    for mode in ("scribe", "assessment"):
        refused(kit.post("/documents", {"mode": mode}), 403, "policy_forbidden", "mode")


def test_practice_documents_need_their_own_key(kit):
    a, ka = kit.practice()
    b, kb = kit.practice()
    for k in (None, "", "x", kb):
        refused(kit.say(a, dockey=k), 403, "policy_forbidden", "document_key")
        refused(kit.get(f"/documents/{a}", dockey=k), 403, "policy_forbidden", "document_key")
    db = sqlite3.connect(kit.path)
    assert ka not in str(db.execute("select * from documents").fetchall())  # only its hash is kept


def test_exam_credentials_are_refused_on_practice_documents(kit):
    _, ex, cand = kit.live()
    doc, key = kit.practice()
    for t in (ex, cand, "x"):
        refused(kit.post(f"/documents/{doc}/verify", INTEGRAL_OK, dockey=key, token=t), 403, "policy_forbidden", "exam_credential_on_practice")
        refused(kit.post("/documents", {"mode": "practice"}, token=t), 403, "policy_forbidden", "exam_credential_on_practice")
    refused(kit.post("/documents", {"mode": "practice"}, secret=SECRET), 403, "policy_forbidden", "exam_credential_on_practice")


def test_utterances_are_chained_and_idempotent(kit):
    doc, key = kit.practice()
    a = kit.say(doc, "முதல்", seq=1, dockey=key)
    again = kit.say(doc, "முதல்", seq=1, dockey=key)
    assert a.status_code == again.status_code == 202
    assert again.json() == {**a.json(), "replayed": True}
    refused(kit.say(doc, "changed", seq=1, dockey=key), 422, "validation_error")
    b = kit.say(doc, "இரண்டு", seq=2, dockey=key).json()
    assert b["prevHash"] == a.json()["hash"] and b["utterance_id"] == 2
    d = kit.get(f"/documents/{doc}/audit", dockey=key).json()
    assert [e["text"] for e in d["ledger"]] == ["முதல்", "இரண்டு"] and d["problems"] == []


@pytest.mark.parametrize("over", [{"text": ""}, {"text": 5}, {"text": "x" * 100_001}, {"client_seq": 0}, {"client_seq": "1"}, {"client_seq": True}, {"client_seq": 1.5}, {"input_layer": "L5"},
                                  {"kind": "note"}, {"input_source": ""}, {"mode": "practice"}, {"ts": 1}])
def test_bad_utterances(kit, over):
    doc, key = kit.practice()
    refused(kit.post(f"/documents/{doc}/utterances", {"text": "x", "client_seq": 1, **over}, dockey=key), 422, "validation_error")
    refused(kit.post(f"/documents/{doc}/utterances", {"text": "x"}, dockey=key), 422, "validation_error")


def test_ops_base_seq_and_idempotency(kit):
    doc, key = kit.practice()
    r = kit.ops(doc, [insert()], 0, idem="one", dockey=key)
    assert r.status_code == 200 and r.json()["applied_seq"] == 1
    assert r.json()["citation_check"]["full_grounding"] is False
    again = kit.ops(doc, [insert()], 0, idem="one", dockey=key)
    assert again.json() == {**r.json(), "replayed": True}
    refused(kit.ops(doc, [insert("n_b")], 0, idem="one", dockey=key), 422, "validation_error")
    b = refused(kit.ops(doc, [insert("n_b")], 0, dockey=key), 409, "stale_base")
    assert b["head_seq"] == 1
    refused(kit.ops(doc, [insert("n_b")], 7, dockey=key), 409, "stale_base")
    for bad in ("", "a" * 129, "tab\there"):
        refused(kit.ops(doc, [insert("n_b")], 1, idem=bad or " " * 0 or "", dockey=key) if bad else
                kit.post(f"/documents/{doc}/ops", {"base_seq": 1, "ops": [insert("n_b")]}, dockey=key), 422, "validation_error")
    d = kit.get(f"/documents/{doc}", dockey=key).json()
    assert d["head_seq"] == 1 and [n["id"] for n in d["nodes"]] == ["n_a"]


def test_a_group_is_atomic(kit):
    doc, key = kit.practice()
    refused(kit.ops(doc, [insert(), insert()], 0, dockey=key), 422, "validation_error")
    refused(kit.ops(doc, [insert(), {"kind": "delete", "target": "n_zz", "transform": "T0", "actor": "student"}], 0, dockey=key), 422, "validation_error")
    assert kit.get(f"/documents/{doc}", dockey=key).json()["nodes"] == []


def test_undo_is_more_ops_and_can_be_replayed(kit):
    doc, key = kit.practice()
    kit.ops(doc, [insert()], 0, dockey=key)
    kit.ops(doc, [{"kind": "replace_subtree", "target": "n_a", "after": {"text": "y"}, "transform": "T0", "actor": "student", "label": "edit"}], 1, dockey=key)
    kit.ops(doc, [{"kind": "set_attr", "target": "n_a", "attr": "amber", "after": True, "transform": "T0", "actor": "student"}], 2, dockey=key)
    r = kit.post(f"/documents/{doc}/undo", {"base_seq": 3, "count": 2}, dockey=key, idem="u")
    assert r.status_code == 200 and r.json()["applied_seq"] == 5
    assert kit.post(f"/documents/{doc}/undo", {"base_seq": 3, "count": 2}, dockey=key, idem="u").json()["replayed"]
    n = kit.get(f"/documents/{doc}", dockey=key).json()["nodes"][0]
    assert n["payload"] == {"text": "x"} and "amber" not in n
    assert kit.get(f"/documents/{doc}?at_seq=3", dockey=key).json()["nodes"][0]["payload"] == {"text": "y"}
    r = kit.post(f"/documents/{doc}/undo", {"base_seq": 5, "count": 50}, dockey=key, idem="u2")
    assert r.json()["applied_seq"] == 6 and kit.get(f"/documents/{doc}", dockey=key).json()["nodes"] == []
    assert kit.post(f"/documents/{doc}/undo", {"base_seq": 6, "count": 1}, dockey=key, idem="u3").json()["ops"] == []
    refused(kit.post(f"/documents/{doc}/undo", {"base_seq": 1, "count": 1}, dockey=key, idem="u4"), 409, "stale_base")
    assert kit.get(f"/documents/{doc}/audit", dockey=key).json()["problems"] == []
    refused(kit.get(f"/documents/{doc}?at_seq=99", dockey=key), 422, "validation_error")
    refused(kit.get(f"/documents/{doc}?at_seq=-1", dockey=key), 422, "validation_error")


def test_the_server_never_stores_a_claimed_verdict(kit):
    doc, key = kit.practice()
    kit.ops(doc, [insert(validation={"status": "verified", "checks": [{"checker": "me", "verdict": "verified", "detail": "trust me"}]})], 0, dockey=key)
    assert kit.get(f"/documents/{doc}", dockey=key).json()["nodes"][0]["validation"] == {"status": "unchecked", "checks": []}
    for attr in ("validation", "id", "type", "version", "__class__", "hint"):
        refused(kit.ops(doc, [{"kind": "set_attr", "target": "n_a", "attr": attr, "after": {"status": "verified", "checks": []}, "transform": "T0", "actor": "student"}], 1, dockey=key),
                403, "policy_forbidden", "not_settable")


SHAPES = [
    [], "x", [5], [{}], [insert() | {"extra": 1}], [insert() | {"kind": "erase"}], [insert() | {"transform": "T9"}], [insert() | {"actor": "root"}], [insert() | {"target": "n_other"}],
    [insert() | {"target": ""}], [{"kind": "insert", "target": "n_a", "transform": "T0", "actor": "student"}], [insert() | {"after": 1}], [insert(payload="x") | {"node": None}],
    [insert(order=5)], [insert(spoken_names="x")], [insert(source={"utterances": "x", "transform": "T0"})], [insert(source=[])], [insert(source={"utterances": [{"id": 1}], "transform": "T0"})],
    [insert(hint="x")], [insert(version=1.5)], [insert(version=True)], [insert(parent=5)], [{k: v for k, v in insert().items() if k != "node"} | {"node": {k: v for k, v in node().items() if k != "claims"}}],
    [{"kind": "move", "target": "n_a", "after": 5, "transform": "T0", "actor": "student"}], [insert() | {"seq": 1, "hash": "x"}], [insert()] * 201,
]


@pytest.mark.parametrize("ops", SHAPES, ids=range(len(SHAPES)))
def test_malformed_ops(kit, ops):
    doc, key = kit.practice()
    refused(kit.ops(doc, ops, 0, dockey=key), 422, "validation_error")
    s, _, cand = kit.live()
    r = kit.ops(s["questions"][0]["document_id"], ops, 0, token=cand)
    assert r.status_code in (403, 422) and r.json()["code"] in ("validation_error", "policy_forbidden")


def test_a_change_that_would_break_an_object_is_refused(kit):
    doc, key = kit.practice()
    kit.ops(doc, [insert()], 0, dockey=key)
    for attr, after in (("source", 5), ("spoken_names", {}), ("order", None), ("claims", "x"), ("role", 5)):
        refused(kit.ops(doc, [{"kind": "set_attr", "target": "n_a", "attr": attr, "after": after, "transform": "T0", "actor": "student"}], 1, dockey=key), 422, "validation_error")
    refused(kit.ops(doc, [{"kind": "set_attr", "target": "n_a", "attr": "source", "transform": "T0", "actor": "student"}], 1, dockey=key), 422, "validation_error")


def test_practice_allows_proposals_but_no_examiner_ops(kit):
    doc, key = kit.practice()
    assert kit.ops(doc, [insert(transform="T4", actor="ai_proposal")], 0, dockey=key).status_code == 200
    refused(kit.ops(doc, [insert("n_b", actor="examiner")], 1, dockey=key), 403, "policy_forbidden", "actor")


# --- concurrency --------------------------------------------------------------------------------------

def _race(n, fn):
    out, gate = [None] * n, threading.Barrier(n)

    def go(i):
        gate.wait()
        out[i] = fn(i)
    ts = [threading.Thread(target=go, args=(i,)) for i in range(n)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    return out


def test_two_writers_at_the_same_base(kit):
    doc, key = kit.practice()
    for base in range(4):
        rs = _race(6, lambda i: kit.ops(doc, [insert(f"n_{base}{i}")], base, idem=f"{base}-{i}", dockey=key))
        assert sorted(r.status_code for r in rs) == [200] + [409] * 5
    d = kit.get(f"/documents/{doc}/audit", dockey=key).json()
    assert len(d["ops"]) == 4 and d["problems"] == []


def test_the_same_request_sent_twice_at_once_is_applied_once(kit):
    doc, key = kit.practice()
    rs = _race(6, lambda i: kit.ops(doc, [insert()], 0, idem="same", dockey=key))
    assert [r.status_code for r in rs] == [200] * 6
    assert sum("replayed" not in r.json() for r in rs) == 1
    us = _race(6, lambda i: kit.say(doc, "x", seq=77, dockey=key))
    assert {r.json()["utterance_id"] for r in us} == {1}
    assert len(kit.get(f"/documents/{doc}/audit", dockey=key).json()["ops"]) == 1


def test_concurrent_utterances_make_one_chain(kit):
    s, ex, cand = kit.live()
    doc = s["questions"][0]["document_id"]
    rs = _race(10, lambda i: kit.say(doc, f"words {i}", seq=i + 1, token=cand))
    assert [r.status_code for r in rs] == [202] * 10
    d = kit.get(f"/documents/{doc}/audit", token=ex).json()
    assert len(d["ledger"]) == 10 and d["problems"] == []
    assert kit.get(f"/exam-sessions/{s['id']}/audit", token=ex).json()["problems"] == []


def test_two_confirmations_submit_once(kit):
    s, ex, cand = kit.live()
    kit.post(f"/exam-sessions/{s['id']}:submit", {"step": "request"}, token=cand)
    rs = _race(4, lambda i: kit.post(f"/exam-sessions/{s['id']}:submit", {"step": "confirm"}, token=cand))
    assert sorted(r.status_code for r in rs) == [200, 423, 423, 423]


# --- exam policy ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("text", ["  SCRIBE,undo ", "\tScribe: \u0b85 \U0001f600 \n", "Scribe,"])
def test_words_are_stored_exactly_as_sent_and_spans_are_over_them(kit, text):
    s, ex, cand = kit.live()
    doc = s["questions"][0]["document_id"]
    assert kit.post(f"/documents/{doc}/utterances", {"text": text, "client_seq": 1, "kind": "command"}, token=cand).status_code == 202
    e = kit.get(f"/documents/{doc}/audit", token=ex).json()["ledger"][0]
    assert (e["text"], e["kind"]) == (text, "command")
    n = len(text.encode("utf-16-le")) // 2

    def cites(end):
        return kit.ops(doc, [insert(source={"utterances": [{"id": 1, "span": [0, end]}], "transform": "T0"})], 0, token=cand)

    refused(cites(n + 1), 403, "policy_forbidden", "ungrounded")
    assert cites(n).status_code == 200


@pytest.mark.parametrize("mode", ["scribe", "assessment"])
def test_exam_ops_policy(kit, mode):
    s, ex, cand = kit.live(mode=mode)
    doc = s["questions"][0]["document_id"]
    kit.say(doc, "x squared", token=cand)

    def no(ops, reason):
        refused(kit.ops(doc, ops, 0, token=cand), 403, "policy_forbidden", reason)

    for t in ("T3", "T4", "T2"):
        no([insert(transform=t)], None)
        no([insert(), {"kind": "move", "target": "n_a", "after": "a2", "transform": t, "actor": "student"}], None)
    no([insert(actor="ai_proposal")], None)
    no([insert(actor="examiner")], "actor")
    no([insert(source={"utterances": [], "transform": "T0"})], "ungrounded")
    no([insert(source={"utterances": [{"id": 2, "span": [0, 1]}], "transform": "T0"})], "ungrounded")
    no([insert(source={"utterances": [{"id": 1, "span": [0, 99]}], "transform": "T0"})], "ungrounded")
    no([insert(source={"utterances": [{"id": 1, "span": [0, 1]}], "transform": "T3"})], "ungrounded")
    no([insert(aiTouched=True)], "ungrounded")
    no([insert(original={"text": "something else"})], "ungrounded")
    no([insert(claims=["c"])], "ungrounded")
    for attr in ("payload", "role", "original", "aiTouched", "claims", "order", "derived_from"):
        no([insert(), {"kind": "set_attr", "target": "n_a", "attr": attr, "after": [], "transform": "T0", "actor": "student"}], "ungrounded")
    no([insert(), {"kind": "set_attr", "target": "n_a", "attr": "validation", "after": {"status": "verified", "checks": []}, "transform": "T0", "actor": "student"}], "not_settable")
    no([insert(), {"kind": "set_attr", "target": "n_a", "attr": "source", "after": {"utterances": [{"id": 9, "span": [0, 1]}], "transform": "T0"}, "transform": "T0", "actor": "student"}], "ungrounded")
    no([insert(), {"kind": "move", "target": "n_a", "after": "zzz", "transform": "T0", "actor": "student"}], "ungrounded")

    r = kit.ops(doc, [insert()], 0, token=cand)
    c = r.json()["citation_check"]
    assert r.status_code == 200 and c["full_grounding"] is False and any("compile" in t for t in c["not_established"])
    log = kit.get(f"/exam-sessions/{s['id']}/audit", token=ex).json()["session"]
    assert sum(e["kind"] == "refused" for e in log) > 10
    assert kit.post(f"/documents/{doc}/undo", {"base_seq": 1, "count": 1}, token=cand, idem="u").json()["applied_seq"] == 2


def test_the_request_never_chooses_the_mode(kit):
    s, ex, cand = kit.live()
    sid, doc = s["id"], s["questions"][0]["document_id"]
    kit.say(doc, token=cand)
    refused(kit.post(f"/documents/{doc}/ops", {"base_seq": 0, "mode": "practice", "ops": [insert(transform="T4")]}, token=cand, idem="k"), 422, "validation_error")
    refused(kit.post(f"/documents/{doc}/verify", {**INTEGRAL_OK, "mode": "practice"}, token=cand), 403, "policy_forbidden")
    for who in (ex, cand):
        r = kit.req("PATCH", f"/exam-sessions/{sid}/paper", {**BY, "mode": "practice"}, token=who)
        refused(r, 403, "policy_forbidden")
    _, key = kit.practice()
    refused(kit.say(doc, dockey=key), 403, "policy_forbidden", "token_missing")
    assert kit.get(f"/exam-sessions/{sid}", token=ex).json()["mode"] == "scribe"


@pytest.mark.parametrize("mode", ["practice", "", "SCRIBE", "exam"])
def test_a_session_is_never_made_in_another_mode(kit, mode):
    r = kit.post("/exam-sessions", {"title": "T", "mode": mode, "baseMinutes": 5, "questions": []}, secret=SECRET)
    assert r.status_code in (403, 422)


def test_no_content_feedback_in_an_exam(kit):
    for mode in ("scribe", "assessment"):
        s, ex, cand = kit.live(mode=mode)
        doc = s["questions"][0]["document_id"]
        for t in (cand, ex):
            refused(kit.post(f"/documents/{doc}/verify", INTEGRAL_OK, token=t), 403, "policy_forbidden")
        kit.submit(s["id"], cand)
        refused(kit.post(f"/documents/{doc}/verify", INTEGRAL_OK, token=ex), 403, "policy_forbidden")


def test_questions_are_not_shown_before_the_start(kit):
    s = kit.session()
    cand = kit.candidate(s["id"])
    v = kit.get(f"/exam-sessions/{s['id']}", token=cand)
    assert "questions" not in v.json() and "Write y" not in v.text and "candidate" not in v.json()
    for q in s["questions"]:
        refused(kit.get(f"/documents/{q['document_id']}", token=cand), 423, "session_closed")
        kit.post(f"/exam-sessions/{s['id']}/questions/{q['id']}:approve", BY, token=s["examiner_token"])
    kit.post(f"/exam-sessions/{s['id']}:start", BY, token=s["examiner_token"])
    q = kit.get(f"/exam-sessions/{s['id']}", token=cand).json()["questions"]
    assert q[0]["text"].startswith("Write y") and "approved" not in q[0]


def test_cannot_start_before_every_question_is_approved_and_editing_revokes(kit):
    s = kit.session()
    ex, sid = s["examiner_token"], s["id"]
    go = lambda: kit.post(f"/exam-sessions/{sid}:start", BY, token=ex)  # noqa: E731
    approve = lambda q: kit.post(f"/exam-sessions/{sid}/questions/{q}:approve", BY, token=ex)  # noqa: E731
    refused(go(), 403, "policy_forbidden")
    approve("q1"), approve("q2")
    kit.req("PATCH", f"/exam-sessions/{sid}/questions/q2", {**BY, "text": "changed"}, token=ex)
    refused(go(), 403, "policy_forbidden")
    approve("q2")
    r = kit.post(f"/exam-sessions/{sid}/questions", {**BY, "text": "third", "module": "code"}, token=ex)
    assert r.json()["questions"][2]["document_id"]
    refused(go(), 403, "policy_forbidden")
    kit.post(f"/exam-sessions/{sid}/questions/q3:remove", BY, token=ex)
    refused(kit.get(f"/documents/{r.json()['questions'][2]['document_id']}", token=ex), 404, "not_found")  # gone with its question
    assert go().status_code == 200
    refused(approve("q1"), 403, "policy_forbidden")
    refused(approve("q9"), 403, "policy_forbidden")
    refused(kit.req("PATCH", f"/exam-sessions/{sid}/questions/q2", {**BY, "text": "late"}, token=ex), 403, "policy_forbidden")
    refused(kit.req("PATCH", f"/exam-sessions/{sid}/paper", {**BY, "baseMinutes": 500}, token=ex), 403, "policy_forbidden")


def test_examiner_actions_need_a_name(kit):
    s, ex, _ = kit.live()
    refused(kit.post(f"/exam-sessions/{s['id']}:resume", {}, token=ex), 422, "validation_error")
    refused(kit.post(f"/exam-sessions/{s['id']}:resume", {"by": "  "}, token=ex), 403, "policy_forbidden")


# --- time and words --------------------------------------------------------------------------------------

def kinds(kit, sid, ex):
    return [e["kind"] for e in kit.get(f"/exam-sessions/{sid}/audit", token=ex).json()["session"]]


def test_refused_words_are_kept_once_and_outside_the_answer(kit):
    s = kit.session()
    sid, ex, doc = s["id"], s["examiner_token"], s["questions"][0]["document_id"]
    cand = kit.candidate(sid)
    for _ in range(3):  # a phone that retries
        b = refused(kit.say(doc, "too early", seq=1, token=cand), 423, "session_closed")
        assert b["words_kept"]
    for q in s["questions"]:
        kit.post(f"/exam-sessions/{sid}/questions/{q['id']}:approve", BY, token=ex)
    kit.post(f"/exam-sessions/{sid}:start", BY, token=ex)
    kit.say(doc, "in time", seq=2, token=cand)
    kit.post(f"/exam-sessions/{sid}:pause", {**BY, "reason": "r"}, token=ex)
    refused(kit.say(doc, "while paused", seq=3, token=cand), 423, "session_closed")
    refused(kit.ops(doc, [insert()], 0, token=cand), 423, "session_closed")
    kit.post(f"/exam-sessions/{sid}:resume", BY, token=ex)
    kit.clock.forward(80 * 60_000)
    refused(kit.say(doc, "too late", seq=4, token=cand), 423, "session_closed")
    assert kit.get(f"/exam-sessions/{sid}", token=cand).json()["state"] == "time_up"
    assert kit.say(doc, "in time", seq=2, token=cand).json()["replayed"]  # already accepted: said so, not refused
    kit.submit(sid, cand)
    refused(kit.say(doc, "after hand-in", seq=5, token=cand), 423, "session_closed")
    a = kit.get(f"/exam-sessions/{sid}/audit", token=ex).json()
    words = [(e["kind"], e["data"]["text"]) for e in a["session"] if e["kind"].endswith("_attempt")]
    assert words == [("early_attempt", "too early"), ("late_attempt", "while paused"), ("late_attempt", "too late"), ("late_attempt", "after hand-in")]
    assert a["heads"][0]["ledgerCount"] == 1 and a["problems"] == []
    kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex)
    b = refused(kit.say(doc, "after sign-off", seq=6, token=cand), 423, "session_closed")
    assert b["words_kept"] is False


def test_time_up_is_recorded_even_when_the_call_that_notices_is_refused(kit):
    s, ex, cand = kit.live()
    kit.clock.forward(10 ** 7)
    refused(kit.post(f"/exam-sessions/{s['id']}:pause", {**BY, "reason": "r"}, token=ex), 403, "policy_forbidden")
    with kit.repo.write() as tx:  # stored, although the call was refused
        assert tx.session_log(s["id"])[-1]["kind"] == "time_up" and tx.session(s["id"]).state == "time_up"


def test_it_never_submits_by_itself(kit):
    s, ex, cand = kit.live()
    sid = s["id"]
    kit.post(f"/exam-sessions/{sid}:submit", {"step": "request"}, token=cand)
    kit.clock.forward(11 * 3600_000)
    for _ in range(3):
        assert kit.get(f"/exam-sessions/{sid}", token=cand).json()["state"] == "time_up"
    refused(kit.post(f"/exam-sessions/{sid}:submit", {"step": "confirm"}, token=cand), 403, "policy_forbidden")
    refused(kit.post(f"/exam-sessions/{sid}:submit", {"step": "confirm"}, token=ex), 403, "policy_forbidden", "wrong_role")
    refused(kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex), 403, "policy_forbidden")
    assert "submit" not in kinds(kit, sid, ex)


def test_other_input_cancels_a_half_made_submission(kit):
    s, ex, cand = kit.live()
    sid, doc = s["id"], s["questions"][0]["document_id"]
    for other in (lambda: kit.say(doc, token=cand), lambda: kit.ops(doc, [insert()], 0, token=cand)):
        assert kit.post(f"/exam-sessions/{sid}:submit", {"step": "request"}, token=cand).json()["awaitingSubmitConfirm"]
        assert other().status_code in (200, 202)
        refused(kit.post(f"/exam-sessions/{sid}:submit", {"step": "confirm"}, token=cand), 403, "policy_forbidden")
    kit.post(f"/exam-sessions/{sid}:submit", {"step": "request"}, token=cand)
    assert kit.post(f"/exam-sessions/{sid}:submit", {"step": "cancel"}, token=cand).json()["cancelled"] is True
    assert kit.post(f"/exam-sessions/{sid}:submit", {"step": "cancel"}, token=cand).json()["cancelled"] is False


def test_extension_is_the_examiners_and_reopens(kit):
    s, ex, cand = kit.live()
    sid, doc = s["id"], s["questions"][0]["document_id"]
    kit.clock.forward(80 * 60_000)
    refused(kit.say(doc, token=cand), 423, "session_closed")
    for m in (0, -5, 10 ** 9):
        refused(kit.post(f"/exam-sessions/{sid}:extend", {**BY, "minutes": m, "reason": "r"}, token=ex), 403, "policy_forbidden")
    refused(kit.post(f"/exam-sessions/{sid}:extend", {**BY, "minutes": "5", "reason": "r"}, token=ex), 422, "validation_error")
    r = kit.post(f"/exam-sessions/{sid}:extend", {**BY, "minutes": 5, "reason": "reader late"}, token=ex)
    assert r.json()["timing"]["remainingMs"] == 300_000 and r.json()["state"] == "live"
    assert kit.say(doc, token=cand).status_code == 202


def test_restart_keeps_the_clock_and_the_session(kit):
    s, ex, cand = kit.live()
    kit.clock.forward(60_000)
    kit.get(f"/exam-sessions/{s['id']}", token=cand)
    kit.clock.m, kit.clock.w = 1, kit.clock.w + 600_000
    app.state.trust = Service(kit.repo, signer=kit.signer, examiner_secret=SECRET, clock=kit.clock, boot="second", verifier=kit.svc.verifier)
    v = kit.get(f"/exam-sessions/{s['id']}", token=cand).json()
    assert v["state"] == "live" and v["timing"]["usedMs"] == 60_000
    assert kinds(kit, s["id"], ex)[-1] == "clock_drift"


def test_another_signing_key_after_a_restart_refuses_old_tokens(kit):
    s, ex, cand = kit.live()
    app.state.trust = Service(kit.repo, signer=Signer(b"q" * 32), examiner_secret=SECRET, clock=kit.clock, boot="second", verifier=kit.svc.verifier)
    refused(kit.get(f"/exam-sessions/{s['id']}", token=cand), 403, "policy_forbidden", "token_invalid")


def test_integrity_events(kit):
    s, ex, cand = kit.live()
    assert kit.post(f"/exam-sessions/{s['id']}/integrity", {"kind": "focus_lost", "detail": "tab"}, token=cand).status_code == 200
    refused(kit.post(f"/exam-sessions/{s['id']}/integrity", {"kind": "submit"}, token=cand), 403, "policy_forbidden")
    assert "focus_lost" in kinds(kit, s["id"], ex)


# --- sign-off, record, signature ---------------------------------------------------------------------------

def finished(kit, sign=True):
    s, ex, cand = kit.live()
    sid, doc = s["id"], s["questions"][0]["document_id"]
    kit.say(doc, "x வர்க்கம்", token=cand)
    kit.ops(doc, [insert(payload={"text": "x வர்க்கம்"})], 0, token=cand)
    kit.submit(sid, cand)
    receipt = kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex).json() if sign else None
    return sid, ex, receipt


def test_the_signed_record_verifies_and_every_edit_is_found(kit):
    sid, ex, receipt = finished(kit)
    pub = kit.signer.public
    assert receipt["ok"] and audit.verify_signed(receipt["receipt"], pub) == []
    b = kit.get(f"/exam-sessions/{sid}/bundle", token=ex).json()
    assert audit.verify_signed(b, pub) == []
    assert b["record"]["state"] == "signed_off" and b["record"]["notEstablished"]
    assert receipt["receipt"]["record"]["sessionLog"] == {"count": len(b["record"]["session"]), "head": b["record"]["session"][-1]["hash"]}
    assert audit.verify_signed(b, Signer(b"z" * 32).public) == ["The signature is not valid."]

    def edits(x, path=()):
        if isinstance(x, dict):
            for k, v in x.items():
                yield from edits(v, (*path, k))
        elif isinstance(x, list):
            for i, v in enumerate(x):
                yield from edits(v, (*path, i))
        else:
            yield path
    paths = list(edits(b["record"]))
    assert len(paths) > 100
    for p in paths:
        t = copy.deepcopy(b)
        at = t["record"]
        for k in p[:-1]:
            at = at[k]
        at[p[-1]] = "altered"
        assert audit.verify_signed(t, pub), p
    for junk in (None, [], {}, {"record": {}}, {**b, "signature": "x"}, {**b, "digest": "0" * 64}, {**b, "record": 5}):
        assert audit.verify_signed(junk, pub)


def test_a_re_signed_but_inconsistent_record_still_fails(kit):
    """Even the key holder cannot produce a verifying record from inconsistent parts by accident."""
    sid, ex, _ = finished(kit)
    rec = kit.get(f"/exam-sessions/{sid}/bundle", token=ex).json()["record"]
    for change in (lambda r: r["questions"][0]["transcript"][0].update(text="forged"), lambda r: r["questions"][0]["ops"].pop(), lambda r: r["session"].pop(3),
                   lambda r: r["questions"].pop(), lambda r: r["paper"].update(baseMinutes=1), lambda r: r.update(mode="assessment"), lambda r: r["questions"][0]["ops"][0].update(transform="T4"),
                   lambda r: r["session"][-2]["data"]["heads"][0].update(opCount=9)):
        r = copy.deepcopy(rec)
        change(r)
        assert audit.verify_signed(audit.signed(kit.signer, r), kit.signer.public)


def test_no_record_before_submission_and_no_sign_off_twice(kit):
    s, ex, cand = kit.live()
    refused(kit.get(f"/exam-sessions/{s['id']}/bundle", token=ex), 403, "policy_forbidden")
    refused(kit.post(f"/exam-sessions/{s['id']}:sign-off", BY, token=ex), 403, "policy_forbidden")
    kit.submit(s["id"], cand)
    assert kit.get(f"/exam-sessions/{s['id']}/bundle", token=ex).status_code == 200
    assert kit.post(f"/exam-sessions/{s['id']}:sign-off", BY, token=ex).json()["ok"]
    refused(kit.post(f"/exam-sessions/{s['id']}:sign-off", BY, token=ex), 423, "session_closed")
    refused(kit.post(f"/exam-sessions/{s['id']}:extend", {**BY, "minutes": 5, "reason": "r"}, token=ex), 423, "session_closed")


@pytest.mark.parametrize("sql", [
    "drop trigger ledger_no_update; update ledger set text = '\"forged\"'",
    "drop trigger ops_no_update; update ops set after = '1'",
    "drop trigger ops_no_delete; delete from ops",
    "drop trigger session_log_no_delete; delete from session_log where seq = 3",
    "drop trigger session_log_no_update; update session_log set entry = json_set(entry, '$.ts', 1) where seq = 2",
])
def test_sign_off_is_refused_when_a_chain_was_altered(kit, sql):
    sid, ex, _ = finished(kit, sign=False)
    db = sqlite3.connect(kit.path)
    db.executescript(sql)
    db.close()
    r = kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex).json()
    assert r["ok"] is False and r["problems"] and "receipt" not in r
    assert kit.get(f"/exam-sessions/{sid}", token=ex).json()["state"] == "submitted"


def test_a_stored_session_that_contradicts_itself_is_refused(kit):
    s, ex, cand = kit.live()
    db = sqlite3.connect(kit.path)
    db.execute("drop trigger sessions_update")
    db.execute("update sessions set data = json_set(data, '$.meta.mode', 'practice')")
    db.commit()
    for t in (ex, cand):
        refused(kit.get(f"/exam-sessions/{s['id']}", token=t), 403, "policy_forbidden", "corrupt_session")


# --- verify -------------------------------------------------------------------------------------------------

def test_verify_endpoint_in_practice(kit):
    doc, key = kit.practice()
    r = kit.post(f"/documents/{doc}/verify", INTEGRAL_OK, dockey=key)
    assert r.status_code == 200 and r.json()["verdict"] == "verified" and r.json()["checker"] == "sympy@1:derivative_equals_integrand"
    refused(kit.post(f"/documents/{doc}/verify", {**INTEGRAL_OK, "result": {"k": "sym", "name": "__import__('os')"}}, dockey=key), 422, "validation_error")
    refused(kit.post(f"/documents/{doc}/verify", INTEGRAL_OK), 403, "policy_forbidden", "document_key")


def test_checker_timeout_is_a_200_with_unchecked(kit):
    kit.svc.verifier = Verifier(budget_ms=100, size=1)
    doc, key = kit.practice()
    r = kit.post(f"/documents/{doc}/verify", {"check": "equivalent", "a": SLOW[0], "b": SLOW[1]}, dockey=key)
    assert r.status_code == 200 and r.json()["verdict"] == "unchecked" and r.json()["code"] == "checker_timeout"
    kit.svc.verifier.close()


# --- privacy --------------------------------------------------------------------------------------------------

def test_content_tokens_and_secrets_are_never_logged(kit, caplog, capfd):
    with caplog.at_level(logging.DEBUG):
        s, ex, cand = kit.live(title="SECRET-TITLE", questions=[{"text": "SECRET-QUESTION", "module": "maths"}])
        doc = s["questions"][0]["document_id"]
        kit.say(doc, "SECRET-WORDS", token=cand)
        kit.ops(doc, [insert(payload={"text": "SECRET-PAYLOAD"})], 0, token=cand)
        kit.ops(doc, [insert(transform="T4", payload={"text": "SECRET-PAYLOAD"})], 1, token=cand)
        kit.post(f"/documents/{doc}/utterances", {"text": "SECRET-WORDS", "client_seq": "bad"}, token=cand)

        def boom(*_a, **_k):
            raise RuntimeError("SECRET-WORDS")
        kit.svc.add_utterance = boom
        r = kit.say(doc, "SECRET-WORDS", token=cand)
        assert r.status_code == 500 and r.json()["code"] == "internal_error" and "SECRET" not in r.text
    out = capfd.readouterr()
    everything = caplog.text + out.out + out.err
    for s_ in ("SECRET-", ex, cand, SECRET):
        assert s_ not in everything


def test_a_write_the_database_refuses_is_a_policy_error_and_rolls_back(kit, monkeypatch):
    """If the validators ever let a T4 through, the trigger still stops it."""
    from app.trust import ops as ops_mod
    s, ex, cand = kit.live()
    doc = s["questions"][0]["document_id"]
    kit.say(doc, token=cand)
    monkeypatch.setattr(ops_mod, "validate_op", lambda *_: None)
    monkeypatch.setattr(ops_mod, "_check_result", lambda *_: None)
    refused(kit.ops(doc, [insert("n_ok"), insert("n_bad", transform="T4")], 0, token=cand), 403, "policy_forbidden", "storage_refused")
    assert kit.get(f"/documents/{doc}", token=ex).json()["head_seq"] == 0


def test_the_service_is_built_once_from_the_environment(tmp_path, monkeypatch):
    for k in ("SCRIBE_SIGNING_KEY", "SCRIBE_EXAMINER_SECRET"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("SCRIBE_DB_PATH", str(tmp_path / "a" / "x.db"))
    monkeypatch.setenv("SCRIBE_SIGNING_KEY_FILE", str(tmp_path / "b" / "key"))
    svc = Service.from_env()
    assert (tmp_path / "a" / "x.db").exists() and (tmp_path / "b" / "key").exists()
    assert svc.signer and svc._secret is None and svc.verifier.budget_ms == 2000
    svc.verifier.close()
    monkeypatch.setenv("SCRIBE_SIGNING_KEY", "not a key")
    bad = Service.from_env()
    assert bad._signer is None
    bad.verifier.close()


def test_session_object_and_row_state_agree(kit):
    s, *_ = kit.live()
    with kit.repo.write() as tx:
        row = tx.session(s["id"])
    assert row.state == row.data["state"] == "live" and isinstance(ExamSession(row.data, kit.clock, "test").timing(), dict)


def test_cors_allows_the_trust_headers(kit):
    r = kit.http.options("/v1/exam-sessions", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "PATCH",
                                                      "Access-Control-Request-Headers": "x-scribe-policy,x-scribe-examiner,x-scribe-document-key,idempotency-key,content-type"})
    assert r.status_code == 200
    r = kit.http.options("/v1/exam-sessions", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in r.headers


def _edited_then_deleted(kit, label="delete paragraph 1"):
    """An exam document whose object was edited (so it differs from its `original`) and then deleted."""
    s, _, cand = kit.live()
    doc = s["questions"][0]["document_id"]
    kit.say(doc, "x then y", seq=1, token=cand)
    kit.ops(doc, [insert(payload={"text": "x"}, original={"text": "x"})], 0, token=cand)
    kit.ops(doc, [{"kind": "replace_subtree", "target": "n_a", "after": {"text": "y"}, "transform": "T0", "actor": "student", "label": "edit"}], 1, token=cand)
    r = kit.ops(doc, [{"kind": "delete", "target": "n_a", "transform": "T0", "actor": "student", "label": label}], 2, token=cand)
    assert r.status_code == 200, r.text
    return doc, cand, r.json()["ops"][0]


@pytest.mark.parametrize("how", ["ops", "undo"])
def test_undoing_the_deletion_of_an_edited_object_is_allowed(kit, how):
    doc, cand, deleted = _edited_then_deleted(kit)
    if how == "undo":
        r = kit.post(f"/documents/{doc}/undo", {"base_seq": 3, "count": 1}, token=cand, idem="u")
    else:
        r = kit.ops(doc, [{**deleted["inverse"], "label": "undo delete paragraph 1"}], 3, token=cand)
    assert r.status_code == 200, r.text
    assert kit.get(f"/documents/{doc}", token=cand).json()["nodes"][0]["payload"] == {"text": "y"}


def test_only_an_exact_undo_may_bring_back_an_object_that_differs_from_its_original(kit):
    doc, cand, deleted = _edited_then_deleted(kit)
    back = deleted["inverse"]
    forged = {**back, "node": {**back["node"], "payload": {"text": "z"}}}
    refused(kit.ops(doc, [{**forged, "label": "undo delete paragraph 1"}], 3, token=cand), 403, "policy_forbidden", "ungrounded")
    refused(kit.ops(doc, [{**back, "label": "insert"}], 3, token=cand), 403, "policy_forbidden", "ungrounded")
    extra = insert("n_b", payload={"text": "x"}, original={"text": "x"})
    refused(kit.ops(doc, [{**back, "label": "undo delete paragraph 1"}, extra], 3, token=cand), 403, "policy_forbidden", "ungrounded")
    other = {**back["node"], "id": "n_c"}
    refused(kit.ops(doc, [{**back, "target": "n_c", "node": other, "label": "undo delete paragraph 1"}], 3, token=cand), 403, "policy_forbidden", "ungrounded")
