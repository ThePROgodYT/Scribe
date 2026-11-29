"""The database refuses on its own: raw SQL, no validators, every conflict clause."""
from __future__ import annotations

import sqlite3

import pytest

from app.trust.canonical import GENESIS, dumps_ascii
from app.trust.chain import make_entry
from app.trust.ops import apply_ops

from .kit import Kit, insert


@pytest.fixture
def kit(tmp_path):
    return Kit(tmp_path)


def raw(kit, *, triggers=False):
    """Someone with the database file open and none of our code (foreign keys and recursive triggers off)."""
    db = sqlite3.connect(kit.path, isolation_level=None)
    db.execute(f"pragma recursive_triggers = {'on' if triggers else 'off'}")
    return db


@pytest.fixture
def filled(kit):
    """A live exam document and a practice document, each with one ledger entry and one op."""
    s, ex, cand = kit.live()
    exam = s["questions"][0]["document_id"]
    prac, key = kit.practice()
    for doc, kw in ((exam, {"token": cand}), (prac, {"dockey": key})):
        assert kit.say(doc, **kw).status_code == 202
        assert kit.ops(doc, [insert()], 0, **kw).status_code == 200
    return kit, s, exam, prac


TABLES = ["ledger", "ops", "session_log", "tokens", "idempotency", "documents"]


@pytest.mark.parametrize("table", TABLES)
def test_update_delete_and_replace_are_refused(filled, table):
    kit, *_ = filled
    db = raw(kit)
    before = db.execute(f"select * from {table}").fetchall()
    assert before
    col = {"ledger": "text", "ops": "after", "session_log": "entry", "tokens": "role", "idempotency": "response", "documents": "mode"}[table]
    attempts = [
        f"update {table} set {col} = '1'", f"update or ignore {table} set {col} = '1'", f"update or replace {table} set {col} = '1'",
        f"delete from {table}", f"insert or replace into {table} select * from {table}", f"replace into {table} select * from {table}",
        f"insert into {table} select * from {table}",
    ]
    for sql in attempts:
        with pytest.raises(sqlite3.Error):
            db.execute(sql)
    for sql in (f"insert or ignore into {table} select * from {table}", f"insert into {table} select * from {table} where true on conflict do nothing",
                f"insert into {table} select * from {table} where true on conflict do update set {col} = '1'"):
        try:
            db.execute(sql)
        except sqlite3.Error:
            pass
    assert db.execute(f"select * from {table}").fetchall() == before


def _entry(db, doc, text="forged"):
    row = db.execute("select seq, hash from ledger where document_id=? order by seq desc limit 1", (doc,)).fetchone()
    return make_entry(row[1], row[0] + 1, 1, "L1", "k", "dictation", text)


def _put_entry(db, doc, e, verb="insert"):
    db.execute(f"{verb} into ledger values (?,?,?,?,?,?,?,?,?)", (doc, e["seq"], e["ts"], e["layer"], dumps_ascii(e["source"]), e["kind"],
                                                                 dumps_ascii(e["text"]), e["prevHash"], e["hash"]))


def test_ledger_only_takes_the_next_link(filled):
    kit, _, exam, prac = filled
    db = raw(kit)
    for doc in (exam, prac):
        good = _entry(db, doc)
        for bad in ({"seq": 1}, {"seq": 3}, {"seq": 0}, {"seq": -1}, {"prevHash": GENESIS}, {"hash": "x" * 64}, {"hash": "ab"}, {"layer": "L9"}, {"kind": "note"}):
            for verb in ("insert", "insert or replace"):
                with pytest.raises(sqlite3.Error):
                    _put_entry(db, doc, {**good, **bad}, verb)
        _put_entry(db, doc, good)  # the next link itself is accepted: the chain is what the triggers protect
    with pytest.raises(sqlite3.Error):
        _put_entry(db, "d_nowhere", make_entry(GENESIS, 1, 1, "L1", "k", "dictation", "x"))
    with pytest.raises(sqlite3.Error):
        _put_entry(db, exam, {**_entry(db, exam), "seq": 2.5})


def _put_op(db, doc, **over):
    row = db.execute("select seq, hash, grp from ops where document_id=? order by seq desc limit 1", (doc,)).fetchone()
    spec = insert("n_z")
    o = apply_ops({}, [spec], group=row[2] + 1, seq=row[0], prev=row[1], ts=1)[0]
    vals = {"document_id": doc, "seq": o["seq"], "grp": o["group"], "kind": o["kind"], "target": dumps_ascii(o["target"]), "transform": o["transform"],
            "actor": o["actor"], "node": dumps_ascii(o["node"]), "inverse": dumps_ascii(o["inverse"]), "ts": 1, "prev_hash": o["prevHash"], "hash": o["hash"], **over}
    db.execute(f"insert into ops ({','.join(vals)}) values ({','.join('?' * len(vals))})", tuple(vals.values()))


T3_NODE = dumps_ascii(insert("n_z", source={"utterances": [], "transform": "T3"})["node"])
INV_T4 = '{"kind":"delete","target":"n_z","transform":"T4","actor":"student"}'
BAD_OPS = [{"transform": "T3"}, {"transform": "T4"}, {"transform": "T2"}, {"transform": "t3"}, {"transform": " T3"}, {"transform": b"T3"}, {"transform": "T5"}, {"transform": None},
           {"actor": "ai_proposal"}, {"actor": "nobody"}, {"node": T3_NODE}, {"inverse": INV_T4}, {"inverse": "{}"}, {"inverse": "not json"}, {"kind": "erase"}]


@pytest.mark.parametrize("over", BAD_OPS, ids=lambda o: str(o)[:40])
def test_exam_guard_refuses_raw_sql(filled, over):
    kit, _, exam, _prac = filled
    db = raw(kit)
    with pytest.raises(sqlite3.Error):
        _put_op(db, exam, **over)
    assert db.execute("select count(*) from ops where document_id=?", (exam,)).fetchone()[0] == 1


def test_the_guard_is_about_exams_only(filled):
    kit, _, exam, prac = filled
    db = raw(kit)
    _put_op(db, prac, transform="T4", actor="ai_proposal")
    _put_op(db, exam)
    with pytest.raises(sqlite3.IntegrityError, match="exam_guard: T3 and T4"):
        _put_op(db, exam, transform="T4")


def test_the_mode_cannot_be_changed_to_get_past_the_guard(filled):
    kit, s, exam, _ = filled
    db = raw(kit)
    for sql in ("update documents set mode='practice', session_id=null, question_id=null, key_hash='x' where id=?",
                "insert or replace into documents values (?, 'practice', null, null, 'x', 1)",
                "delete from documents where id=?"):
        with pytest.raises(sqlite3.Error):
            db.execute(sql, (exam,))
    for sql in ("update sessions set mode='practice' where id=?", "update sessions set mode='assessment' where id=?", "delete from sessions where id=?",
                "update sessions set data = json_set(data, '$.meta.mode', 'assessment') where id=?",
                "update sessions set data = json_set(data, '$.questions', json('[]')) where id=?",
                "update sessions set data = json_set(data, '$.meta.baseMinutes', 999) where id=?",
                "update sessions set state='draft' where id=?", "update sessions set state='signed_off' where id=?",
                "insert or replace into sessions values (?, 'assessment', 'draft', 1, '{}')"):
        with pytest.raises(sqlite3.Error):
            db.execute(sql, (s["id"],))
    with pytest.raises(sqlite3.Error):  # an exam document in a session of another mode
        db.execute("insert into documents values ('d_x','assessment',?,'q1',null,1)", (s["id"],))
    with pytest.raises(sqlite3.Error):
        db.execute("insert into documents values ('d_x','scribe',null,null,null,1)")


def test_nothing_is_written_outside_a_live_session(filled):
    kit, s, exam, _ = filled
    db = raw(kit)
    kit.post(f"/exam-sessions/{s['id']}:pause", {"by": "x", "reason": "r"}, token=s["examiner_token"])
    with pytest.raises(sqlite3.IntegrityError, match="session_closed"):
        _put_entry(db, exam, _entry(db, exam))
    with pytest.raises(sqlite3.IntegrityError, match="session_closed"):
        _put_op(db, exam)


def test_the_log_is_sealed_after_sign_off(kit):
    s, ex, cand = kit.live()
    kit.submit(s["id"], cand)
    assert kit.post(f"/exam-sessions/{s['id']}:sign-off", {"by": "x"}, token=ex).json()["ok"]
    db = raw(kit)
    n, h = db.execute("select seq, hash from session_log order by seq desc limit 1").fetchone()
    with pytest.raises(sqlite3.IntegrityError, match="signed off"):
        db.execute("insert into session_log values (?,?,'{}',?,?)", (s["id"], n + 1, h, "a" * 64))
    with pytest.raises(sqlite3.IntegrityError, match="signed off"):
        db.execute("update sessions set state='live' where id=?", (s["id"],))


def test_a_revocation_cannot_be_taken_back(filled):
    kit, s, *_ = filled
    kit.candidate(s["id"])  # replaces, so revokes, the first
    db = raw(kit)
    assert db.execute("select count(*) from revocations").fetchone()[0] == 1
    for sql in ("delete from revocations", "update revocations set reason='closed'", "insert or replace into revocations select * from revocations"):
        with pytest.raises(sqlite3.Error):
            db.execute(sql)


def test_dropping_a_trigger_and_editing_is_still_detected(filled):
    """The honest limit: whoever can write the file can drop triggers. The chain then names the change."""
    kit, s, exam, _ = filled
    db = raw(kit)
    db.execute("drop trigger ledger_no_update")
    db.execute("""update ledger set text = '"something else"' where document_id = ?""", (exam,))
    r = kit.get(f"/exam-sessions/{s['id']}/audit", token=s["examiner_token"])
    assert any("altered" in p for p in r.json()["problems"])


def test_words_come_back_exactly(kit):
    doc, key = kit.practice()
    texts = ["வணக்கம் 😀", "a\u0000b", "\ud83d", "  \x7f", "'; drop table ledger; --"]
    for i, t in enumerate(texts, 1):
        assert kit.say(doc, t, seq=i, dockey=key).status_code == 202
    got = kit.get(f"/documents/{doc}/audit", dockey=key).json()
    assert [e["text"] for e in got["ledger"]] == texts
    assert got["problems"] == []
