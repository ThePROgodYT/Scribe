"""Documents, objects and history over HTTP on a real PostgreSQL. One database for the file: every test signs in as new users."""
from __future__ import annotations

import json
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.api_v1 import models
from app.api_v1.payloads import SHAPES
from app.api_v1.routes import Api
from app.main import app
from tests import pg
from tests.tokens_kit import bearer, settings

NOWHERE = "eeeeeeee-0009-4000-8000-000000000009"


@pytest.fixture(scope="module")
def db(pg_server):
    it = pg.Db(pg_server, pg_server.clone())
    yield it
    it.drop()


@pytest.fixture(scope="module")
def api(db):
    app.state.api_v1 = Api(settings(database_url=db.app_url), pool_size=12)
    yield app.state.api_v1
    app.state.api_v1.close()
    app.state.api_v1 = None


class User:
    def __init__(self):
        self.id = str(uuid4())
        self.c = TestClient(app, raise_server_exceptions=False)

    def __call__(self, verb: str, path: str = "", body=None, key: str | None = "new", **headers):
        h = {**bearer(self.id), **headers}
        if verb == "POST" and key:
            h["Idempotency-Key"] = str(uuid4()) if key == "new" else key
        return self.c.request(verb, f"/api/v1/documents{path}", headers=h, **({} if body is None else {"json": body}))

    def ok(self, *a, **kw) -> dict:
        r = self(*a, **kw)
        assert r.status_code in (200, 201), r.text
        assert r.headers["cache-control"] == "no-store"
        return r.json()

    def doc(self, title="Motion", subject="physics", **kw) -> dict:
        return self.ok("POST", "", {"title": title, "subject": subject, **kw})

    def get(self, d) -> dict:
        return self.ok("GET", f"/{d['id']}")

    def add(self, d, text="x", **kw) -> dict:
        return self.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "paragraph", "payload": {"text": text}, **kw})

    def post(self, d, what, **kw) -> dict:
        return self.ok("POST", f"/{d['id']}/{what}", {"base_version": d["version"], **kw})

    def edit(self, d, obj, **kw) -> dict:
        return self.ok("PATCH", f"/{d['id']}/objects/{obj}", {"base_version": d["version"], **kw})

    def list(self, **q) -> dict:
        r = self.c.get("/api/v1/documents", params=q, headers=bearer(self.id))
        assert r.status_code == 200, r.text
        return r.json()


@pytest.fixture
def ann(api):
    return User()


@pytest.fixture
def bea(api):
    return User()


def texts(d) -> list[str]:
    return [o["payload"]["text"] for o in d["objects"]]


def refused(r, status, code, **extra):
    assert (r.status_code, r.json()["code"]) == (status, code), r.text
    assert r.headers["content-type"] == "application/problem+json"
    assert r.json().items() >= extra.items()


SUMMARY = {"id", "title", "subject", "language", "status", "favourite", "mode", "excerpt", "object_count", "version", "created_at", "updated_at", "deleted_at"}


# --- documents -------------------------------------------------------------------------------------------

def test_create_and_read(ann, db):
    d = ann.doc("  The range  ", language="ta", words="Hello")
    assert set(d) == SUMMARY | {"words", "objects", "history"}
    assert (d["title"], d["subject"], d["language"], d["status"], d["favourite"], d["mode"], d["version"], d["deleted_at"], d["excerpt"], d["object_count"]) == \
        ("The range", "physics", "ta", "draft", False, "practice", 1, None, "Hello", 0)
    assert d["objects"] == [] and d["history"] == {"number": 1, "can_undo": False, "can_redo": False}
    assert {k: v for k, v in d["words"][0].items() if k != "received_at"} == {"seq": 1, "text": "Hello", "language": "ta"}
    assert d["created_at"].endswith("+00:00") and d["words"][0]["received_at"].endswith("+00:00")
    assert ann.get(d) == d and db.admin(f"select user_id::text, id::text from scribe.documents where id = '{d['id']}'") == [(ann.id, d["id"])]
    assert ann.doc()["words"] == [] and ann.ok("POST", "", {"title": "x", "subject": "music", "words": "y", "words_language": "hi"})["words"][0]["language"] == "hi"


EXACT = ["  Scribe, X SQUARED plus  1 ", "\r\n\ttab\r\nend\n", "é and é", "பகுதி क्‍ष", "\U0001f3b5 ‮right", " ", "% _ \\ ' \" \\u0041 {}", "x" * 20000]


@pytest.mark.parametrize("words", EXACT, ids=range(len(EXACT)))
def test_words_are_kept_exactly(ann, db, words):
    d = ann.doc(words=words)
    assert d["words"][0]["text"] == words and ann.get(d)["words"][0]["text"] == words
    d = ann.ok("POST", f"/{d['id']}/words", {"base_version": 1, "text": words, "language": "en"})
    assert [w["seq"] for w in d["words"]] == [1, 2] and d["version"] == 2 and d["history"]["number"] == 1  # words are recorded, and not undone
    got = db.admin(f"select text, units from scribe.document_words where document_id = '{d['id']}'")
    assert got == [(words, len(words.encode("utf-16-le")) // 2)] * 2


def test_words_cannot_be_changed_by_anyone(ann, db):
    d = ann.doc(words="mine")
    for sql in (f"update scribe.document_words set text = 'x' where document_id = '{d['id']}'", f"delete from scribe.document_words where document_id = '{d['id']}'"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            db.admin(sql)  # a superuser
    for verb in ("PATCH", "PUT", "DELETE"):
        assert ann(verb, f"/{d['id']}/words", {}).status_code == 405 and ann(verb, f"/{d['id']}/words/1", {}).status_code == 404
    refused(ann("PATCH", f"/{d['id']}", {"base_version": 1, "words": "x"}), 422, "validation_error")


@pytest.mark.parametrize("body", [
    {}, [], None, {"title": "x"}, {"subject": "physics"}, {"title": "", "subject": "physics"}, {"title": " ", "subject": "physics"}, {"title": "x" * 201, "subject": "physics"},
    {"title": "a\nb", "subject": "physics"}, {"title": 1, "subject": "physics"}, *[{"title": "x", "subject": s} for s in ("Physics", "alchemy", None, 1, "")],
    *[{"title": "x", "subject": "physics", k: v} for k, v in (
        ("language", "fr"), ("language", None), ("words", ""), ("words", "x" * 20001), ("words", "a\x00b"), ("words", 1), ("words_language", "en"), ("id", NOWHERE),
        ("user_id", NOWHERE), ("status", "ready"), ("favourite", True), ("mode", "assessment"), ("version", 3), ("deleted_at", None), ("objects", []), ("unknown", 1))],
], ids=lambda _: "")
def test_bad_creates(ann, body):
    refused(ann("POST", "", body if body is not None else json.loads("null")) if body is not None else ann.c.post(
        "/api/v1/documents", content=b"null", headers={**bearer(ann.id), "Idempotency-Key": "k", "content-type": "application/json"}), 422, "validation_error")
    assert ann.list()["items"] == []


def test_lone_surrogates_are_refused_and_not_stored(ann):
    for raw in (b'{"title":"x","subject":"physics","words":"a\\ud800b"}', b'{"title":"a\\udc00","subject":"physics"}'):
        r = ann.c.post("/api/v1/documents", content=raw, headers={**bearer(ann.id), "Idempotency-Key": "k", "content-type": "application/json"})
        refused(r, 422, "validation_error")


def test_change(ann):
    d = ann.doc()
    r = ann.ok("PATCH", f"/{d['id']}", {"base_version": 1, "title": " New ", "subject": "music", "language": "kn", "status": "ready", "favourite": True})
    assert set(r) == SUMMARY and (r["title"], r["subject"], r["language"], r["status"], r["favourite"], r["version"]) == ("New", "music", "kn", "ready", True, 2)
    assert r["updated_at"] > d["updated_at"] and r["created_at"] == d["created_at"]
    for base in (1, 3):
        refused(ann("PATCH", f"/{d['id']}", {"base_version": base, "title": "x"}), 409, "stale_base", head_version=2)
    assert ann.get(d)["title"] == "New"


@pytest.mark.parametrize("change", [{}, {"title": ""}, {"title": None}, {"favourite": 1}, {"status": "Ready"}, {"status": "verified"}, {"mode": "practice"}, {"deleted_at": None},
                                    {"version": 1}, {"user_id": NOWHERE}, {"objects": []}, {"subject": None}], ids=lambda _: "")
def test_bad_changes(ann, change):
    d = ann.doc()
    refused(ann("PATCH", f"/{d['id']}", {"base_version": 1, **change}), 422, "validation_error")
    for base in ("1", True, 1.5, 0, None):
        refused(ann("PATCH", f"/{d['id']}", {"base_version": base, "title": "x"}), 422, "validation_error")
    assert ann.get(d) == d


def test_a_value_is_never_quoted(ann):
    d = ann.doc()
    for r in (ann("POST", "", {"title": "s3cret\nx", "subject": "physics"}), ann("POST", "", {"title": "x", "subject": "s3cret"}),
              ann("POST", f"/{d['id']}/objects", {"base_version": 1, "kind": "s3cret", "payload": {}}), ann("GET", "?q=s3cret%00"), ann("GET", "?s3cret=1"),
              ann("POST", f"/{d['id']}/objects", {"base_version": 1, "kind": "equation", "payload": {"latex": ["s3cret"]}})):
        assert r.status_code == 422 and "s3cret" not in r.text, r.text


# --- one user and another -----------------------------------------------------------------------------------

def every_call(doc: str, obj: str):
    based = {"base_version": 1}
    return [("GET", f"/{doc}", None), ("PATCH", f"/{doc}", {**based, "title": "x"}), ("POST", f"/{doc}/duplicate", based), ("POST", f"/{doc}/bin", based),
            ("POST", f"/{doc}/restore", based), ("DELETE", f"/{doc}?base_version=1", None), ("POST", f"/{doc}/words", {**based, "text": "x", "language": "en"}),
            ("POST", f"/{doc}/objects", {**based, "kind": "paragraph", "payload": {"text": "x"}}), ("POST", f"/{doc}/objects/order", {**based, "ids": []}),
            ("PATCH", f"/{doc}/objects/{obj}", {**based, "title": "x"}), ("DELETE", f"/{doc}/objects/{obj}?base_version=1", None), ("POST", f"/{doc}/undo", based),
            ("POST", f"/{doc}/redo", based), ("GET", f"/{doc}/versions", None), ("GET", f"/{doc}/versions/1", None), ("POST", f"/{doc}/versions/1/restore", based)]


def test_anothers_unknown_and_misspelt_ids_are_the_same_404(ann, bea, db):
    theirs = bea.add(bea.doc(words="secret"), "secret")
    binned = bea.doc("in the bin")
    bea.post(binned, "bin")
    before = [db.admin(f"select * from scribe.{t} where user_id = '{bea.id}' order by id") for t in ("documents", "objects", "versions", "document_words")]
    answers = set()
    for doc in (theirs["id"], binned["id"], NOWHERE, theirs["id"].upper(), "x", "0", "%00", f"{{{theirs['id']}}}", "00000000-0000-0000-0000-000000000000"):
        for verb, path, body in every_call(doc, theirs["object_id"]):
            r = ann(verb, path, body, key=str(uuid4()))
            assert r.status_code == 404, (verb, path, r.text)
            answers.add(r.text)
    assert len(answers) == 1
    mine = ann.doc()
    for obj in (theirs["object_id"], NOWHERE, "x"):  # another's object in one's own document
        for verb, path, body in (("PATCH", f"/{mine['id']}/objects/{obj}", {"base_version": 1, "title": "x"}), ("DELETE", f"/{mine['id']}/objects/{obj}?base_version=1", None)):
            assert ann(verb, path, body).text in answers
    for after in (theirs["object_id"], NOWHERE):
        refused(ann("POST", f"/{mine['id']}/objects", {"base_version": 1, "kind": "paragraph", "payload": {"text": "x"}, "after": after}), 422, "validation_error")
        refused(ann("POST", f"/{mine['id']}/objects/order", {"base_version": 1, "ids": [after]}), 422, "validation_error")
    assert ann.get(mine) == mine and [i["id"] for i in ann.list()["items"]] == [mine["id"]]
    assert before == [db.admin(f"select * from scribe.{t} where user_id = '{bea.id}' order by id") for t in ("documents", "objects", "versions", "document_words")]


def test_who_is_calling(ann, db):
    d = ann.doc()
    for verb, path, body in [("GET", "", None), ("POST", "", {"title": "x", "subject": "physics"}), *every_call(d["id"], NOWHERE)]:
        r = ann.c.request(verb, f"/api/v1/documents{path}", json=body, headers={"Idempotency-Key": "k"})
        refused(r, 401, "unauthenticated")
        for exam in ("X-Scribe-Policy", "X-Scribe-Examiner"):  # nothing of an exam works here
            refused(ann(verb, path, body, key="k", **{exam: "x"}), 403, "policy_forbidden", reason="exam_credentials")
    assert ann.get(d) == d
    db.admin(f"update scribe.users set deleted_at = now() where id = '{ann.id}'")
    for verb, path, body in [("GET", "", None), *every_call(d["id"], NOWHERE)]:
        refused(ann(verb, path, body), 403, "account_closed")


def test_no_exam_answer_can_be_stored(ann, db):
    d = ann.doc()
    for mode in ("scribe", "assessment", "exam", ""):
        with pytest.raises(psycopg.errors.IntegrityError):
            db.admin(f"update scribe.documents set mode = '{mode}' where id = '{d['id']}'")
        with pytest.raises(psycopg.errors.CheckViolation):
            db.admin(f"insert into scribe.documents (user_id, title, subject, mode) values ('{ann.id}', 'x', 'physics', '{mode}')")


# --- the list -------------------------------------------------------------------------------------------------

def pages(u, between=lambda n: None, **q) -> list[str]:
    out, cursor, n = [], {}, 0
    while True:
        r = u.list(**q, **cursor)
        out += [i["id"] for i in r["items"]]
        if not r["next_cursor"]:
            return out
        between(n)
        n, cursor = n + 1, {"cursor": r["next_cursor"]}


def test_list_shape_and_filters(ann):
    a, b, c = ann.doc("Alpha", "physics", words="y" * 300), ann.doc("Beta", "music"), ann.doc("Gamma", "music")
    ann.ok("PATCH", f"/{b['id']}", {"base_version": 1, "favourite": True})
    ann.post(c, "bin")
    items = ann.list()["items"]
    assert [i["title"] for i in items] == ["Beta", "Alpha"] and set(items[0]) == SUMMARY and items[1]["excerpt"] == "y" * 200
    for q, want in (({"subject": "music"}, ["Beta"]), ({"subject": "biology"}, []), ({"favourite": "true"}, ["Beta"]), ({"favourite": "false"}, ["Alpha"]),
                    ({"bin": "true"}, ["Gamma"]), ({"bin": "true", "favourite": "true"}, []), ({"q": "ALPH"}, ["Alpha"]), ({"q": "a", "subject": "physics"}, ["Alpha"]),
                    ({"sort": "updated"}, ["Beta", "Alpha"]), ({"updated_from": "2000-01-01T00:00:00Z"}, ["Beta", "Alpha"]), ({"updated_to": "2000-01-01T00:00:00Z"}, []),
                    ({"updated_from": (datetime.now(UTC) + timedelta(days=1)).isoformat()}, [])):
        assert [i["title"] for i in ann.list(**q)["items"]] == want, q
    ann.ok("PATCH", f"/{a['id']}", {"base_version": 1, "status": "ready"})
    assert [i["title"] for i in ann.list(sort="updated")["items"]] == ["Alpha", "Beta"]
    at = ann.get(a)["updated_at"]
    assert [i["title"] for i in ann.list(updated_from=at)["items"]] == ["Alpha"] and [i["title"] for i in ann.list(updated_to=at)["items"]] == ["Beta"]


def test_search_is_plain_text(ann):
    titles = ["100% sure", "100 sure", "a_b", "axb", "back\\slash", "backslash", "it's", "%", "தமிழ் x", "drop'); --"]
    for t in titles:
        ann.doc(t)
    for q, want in (("%", {"100% sure", "%"}), ("_", {"a_b"}), ("\\", {"back\\slash"}), ("a_b", {"a_b"}), ("it's", {"it's"}), ("'", {"it's", "drop'); --"}), ("மி", {titles[8]}),
                    ("100%", {"100% sure"}), ("\\%", set()), (":u", set()), ("nothing", set())):
        assert {i["title"] for i in ann.list(q=q)["items"]} == want, q


@pytest.mark.parametrize("q", ["limit=0", "limit=101", "limit=x", "limit=-1", "limit=1.5", "limit=1&limit=2", "limit=١", "sort=title", "sort=", "subject=Physics", "subject=", "favourite=1",
                               "favourite=", "bin=True", "updated_from=2026-11-30", "updated_from=2026-11-30T00:00:00", "updated_from=0001-01-01T00:00:00+14:00",
                               "updated_to=2026-13-01T00:00:00Z", "updated_to=now", "q=", f"q={'x' * 101}", "q=%00", "unknown=1", "user_id=x", "owner=x",
                               "cursor=", "cursor=x", "cursor=!!!", "cursor=W10", "cursor=WzEsMiwzXQ", f"cursor={'A' * 301}", "cursor=e30", "cursor=%00"])
def test_bad_queries(ann, q):
    refused(ann("GET", f"?{q}"), 422, "validation_error")


def test_a_cursor_belongs_to_its_list(ann, bea):
    mine, theirs = [ann.doc() for _ in range(3)], [bea.doc() for _ in range(3)]
    cursor = ann.list(limit=1)["next_cursor"]
    for q in ("subject=physics", "sort=updated", "bin=true", "q=x", "favourite=false"):
        refused(ann("GET", f"?cursor={cursor}&{q}"), 422, "validation_error")
    assert {i["id"] for i in bea.list(cursor=cursor)["items"]} <= {d["id"] for d in theirs}  # a place in time, and nothing of its maker
    assert [i["id"] for i in ann.list(cursor=cursor, limit=100)["items"]] == [mine[1]["id"], mine[0]["id"]]


def test_the_list_is_stable_while_it_is_written(ann):
    docs = [ann.doc(f"d{i}") for i in range(9)]
    stay, gone, added = {d["id"] for d in docs[:8]}, docs[8]["id"], []

    def between(n):
        added.append(ann.doc("new")["id"])
        for i in (0, 4, 7):  # seen and unseen ones are edited, so that their updated_at moves
            ann.ok("PATCH", f"/{docs[i]['id']}", {"base_version": n + 1, "title": f"again {n}"})
        if n == 0:
            ann.post(docs[8], "bin")

    seen = pages(ann, between, limit=3)
    assert len(seen) == len(set(seen)) and set(seen) - {gone} == stay and not set(seen) & set(added)
    seen = pages(ann, lambda n: ann.doc("newer"), limit=2, sort="updated")
    assert len(seen) == len(set(seen)) >= 10


def test_many_at_one_moment_are_each_listed_once(ann, db):
    ann.list()
    db.admin(f"insert into scribe.documents (user_id, title, subject) select '{ann.id}', 'same', 'music' from generate_series(1, 25)")  # one created_at
    seen = pages(ann, limit=4)
    assert len(seen) == len(set(seen)) == 25


def count_statements(api, work) -> int:
    seen: list[str] = []

    def on(conn, cursor, statement, *_):
        seen.append(statement)
    event.listen(api.db.engine, "before_cursor_execute", on)
    try:
        work()
    finally:
        event.remove(api.db.engine, "before_cursor_execute", on)
    return len(seen)


def test_the_number_of_statements_does_not_grow(api, ann):
    d = ann.add(ann.doc(words="x"))
    few = count_statements(api, lambda: ann.list(limit=100)), count_statements(api, lambda: ann.get(d)), count_statements(api, lambda: ann.ok("GET", f"/{d['id']}/versions"))
    for i in range(12):
        ann.add(ann.doc(words="x"))
        d = ann.add(d)
        d = ann.ok("POST", f"/{d['id']}/words", {"base_version": d["version"], "text": "x", "language": "en"})
    many = count_statements(api, lambda: ann.list(limit=100)), count_statements(api, lambda: ann.get(d)), count_statements(api, lambda: ann.ok("GET", f"/{d['id']}/versions"))
    assert many == few and max(many) <= 5  # two settings, the account, one query or (for versions) two


# --- the bin ---------------------------------------------------------------------------------------------------

def test_the_bin(ann, db):
    d = ann.add(ann.doc(words="kept"), "kept")
    refused(ann("DELETE", f"/{d['id']}?base_version={d['version']}"), 409, "not_in_bin")
    refused(ann("POST", f"/{d['id']}/restore", {"base_version": d["version"]}), 409, "not_in_bin")
    b = ann.post(d, "bin")
    assert set(b) == SUMMARY and b["deleted_at"] and b["version"] == d["version"] + 1
    assert ann.list()["items"] == [] and ann.list(bin="true")["items"] == [b]
    assert texts(ann.get(d)) == ["kept"] and len(ann.ok("GET", f"/{d['id']}/versions")["items"]) == 2  # readable, so that it can be recognised
    now = {"base_version": b["version"]}
    for verb, path, body in (("PATCH", "", {**now, "title": "x"}), ("POST", "/bin", now), ("POST", "/duplicate", now), ("POST", "/words", {**now, "text": "x", "language": "en"}),
                             ("POST", "/objects", {**now, "kind": "paragraph", "payload": {"text": "x"}}), ("POST", "/objects/order", {**now, "ids": [d["object_id"]]}),
                             ("PATCH", f"/objects/{d['object_id']}", {**now, "title": "x"}), ("DELETE", f"/objects/{d['object_id']}?base_version={b['version']}", None),
                             ("POST", "/undo", now), ("POST", "/redo", now), ("POST", "/versions/1/restore", now)):
        refused(ann(verb, f"/{d['id']}{path}", body), 409, "in_bin")
    for q in ("", "?base_version=x", "?base_version=", "?base_version=0", f"?base_version={b['version']}&base_version=1", "?base_version=1&force=true"):
        refused(ann("DELETE", f"/{d['id']}{q}"), 422, "validation_error")  # only on request, and with the version
    refused(ann("DELETE", f"/{d['id']}?base_version=1"), 409, "stale_base", head_version=b["version"])
    r = ann.post(b, "restore")
    assert r["deleted_at"] is None and texts(ann.get(d)) == ["kept"] and ann.list()["items"] == [r]
    b = ann.post(r, "bin")
    assert ann.ok("DELETE", f"/{d['id']}?base_version={b['version']}") == {"deleted": d["id"]}
    for verb, path, body in every_call(d["id"], d["object_id"]):
        assert ann(verb, path, body).status_code == 404, path
    for t in ("documents", "objects", "versions", "document_words"):
        assert db.admin(f"select count(*) from scribe.{t} where user_id = '{ann.id}'") == [(0,)]


# --- creating once -----------------------------------------------------------------------------------------------

def test_a_retry_makes_no_second_document(ann, bea, db):
    body = {"title": "Once", "subject": "physics", "words": "x"}
    first, again = ann("POST", "", body, key="k1"), ann("POST", "", body, key="k1")
    assert (first.status_code, again.status_code) == (201, 200) and first.json() == again.json()
    refused(ann("POST", "", {**body, "title": "Other"}, key="k1"), 409, "idempotency_key_reused")
    refused(ann("POST", f"/{first.json()['id']}/duplicate", {"base_version": 1}, key="k1"), 409, "idempotency_key_reused")
    assert bea("POST", "", body, key="k1").status_code == 201  # a key is its user's own
    d = ann.ok("PATCH", f"/{first.json()['id']}", {"base_version": 1, "title": "Renamed"})
    assert ann("POST", "", body, key="k1").json()["title"] == "Renamed"  # the document as it is now
    b = ann.post(d, "bin")
    assert ann("POST", "", body, key="k1").json()["deleted_at"]
    ann.ok("DELETE", f"/{d['id']}?base_version={b['version']}")
    refused(ann("POST", "", body, key="k1"), 404, "not_found")  # deleted, and a late retry does not bring it back
    assert ann.list()["items"] == []
    for key in (None, "", "x" * 129, "a\tb"):
        refused(ann("POST", "", body, key=key) if key is None else ann("POST", "", body, key=None, **{"Idempotency-Key": key}), 422, "validation_error")
    refused(ann("POST", "", {"title": "", "subject": "x"}, key="k2"), 422, "validation_error")
    assert ann("POST", "", body, key="k2").status_code == 201  # what failed did not use the key


def test_a_retry_of_everything_else_that_makes_something(ann):
    d = ann.doc()
    for path, body, count in (("objects", {"kind": "paragraph", "payload": {"text": "x"}}, "objects"), ("words", {"text": "x", "language": "en"}, "words")):
        body = {**body, "base_version": d["version"]}
        first, again = ann("POST", f"/{d['id']}/{path}", body, key=path), ann("POST", f"/{d['id']}/{path}", body, key=path)
        assert (first.status_code, again.status_code) == (201, 200) and first.json() == again.json() and len(again.json()[count]) == 1
        refused(ann("POST", f"/{d['id']}/{path}", body), 409, "stale_base")  # another key is another request
        refused(ann("POST", f"/{d['id']}/{path}", {**body, "base_version": 9}, key=path), 409, "idempotency_key_reused")
        d = first.json()
    body = {"base_version": d["version"]}
    first, again = ann("POST", f"/{d['id']}/duplicate", body, key="d"), ann("POST", f"/{d['id']}/duplicate", body, key="d")
    assert (first.status_code, again.status_code) == (201, 200) and first.json() == again.json() and len(ann.list()["items"]) == 2
    refused(ann("POST", f"/{d['id']}/objects", {"base_version": 1, "kind": "label", "payload": {"text": "x"}}, key="late"), 409, "stale_base")
    assert ann("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "label", "payload": {"text": "x"}}, key="late").status_code == 201


def test_old_keys_are_forgotten(ann, db):
    ann("POST", "", {"title": "x", "subject": "physics"}, key="old")
    db.admin("alter table scribe.idempotency_keys disable trigger touch_row",
             f"update scribe.idempotency_keys set created_at = now() - interval '25 hours' where user_id = '{ann.id}'", "alter table scribe.idempotency_keys enable trigger touch_row")
    ann("POST", "", {"title": "x", "subject": "physics"}, key="new one")
    assert db.admin(f"select key from scribe.idempotency_keys where user_id = '{ann.id}'") == [("new one",)]
    db.admin(f"insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) select '{ann.id}', 'n' || n, '', gen_random_uuid() from generate_series(1, 2100) n")
    ann.doc()
    assert db.admin(f"select count(*) from scribe.idempotency_keys where user_id = '{ann.id}'")[0][0] <= 2001


# --- objects -----------------------------------------------------------------------------------------------------

GOOD = {
    "paragraph": {"text": "  kept\r\nas it is தமிழ் \U0001f3b5"}, "heading": {"text": "Range", "level": 2}, "list": {"ordered": True, "items": ["a", ""]},
    "equation": {"latex": r"R = \frac{v_0^2}{g}", "variables": [{"symbol": "R", "meaning": "range", "unit": "m"}, {"symbol": "g", "meaning": "gravity"}]},
    "diagram": {"labels": ["mg", "N"]}, "graph": {"x_label": "t", "y_label": "h", "points": [{"x": 0, "y": 0}, {"x": 1.5, "y": -2e-9}]},
    "code": {"language": "python", "code": "def f():\n\treturn 1\n"}, "music": {"notation": "sargam", "text": "S R G"}, "label": {"text": "Force"},
}


def test_every_kind(ann, db):
    assert set(GOOD) == set(SHAPES) == set(models.KINDS)
    d = ann.doc()
    for kind, payload in GOOD.items():
        d = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": kind, "payload": payload, "title": " T ", "description": " D ", "spoken_names": ["the range"]})
        o = d["objects"][-1]
        assert (o["id"], o["kind"], o["payload"], o["title"], o["description"], o["spoken_names"]) == (d["object_id"], kind, payload, "T", " D ", ["the range"])
        assert set(o) == {"id", "kind", "title", "description", "payload", "spoken_names", "position", "provenance", "validation"}
        assert o["provenance"] == {"transform": None, "actor": "student", "sources": []}
        assert o["validation"] == {"state": "not-validated", "verdict": "unchecked", "checks": []}
    assert [o["position"] for o in d["objects"]] == list(range(1, 10)) and d["history"]["number"] == 10 and d["version"] == 10 and d["object_count"] == 9
    with pytest.raises(psycopg.errors.CheckViolation):
        db.admin(f"insert into scribe.objects (user_id, document_id, kind, payload, position) values ('{ann.id}', '{d['id']}', 'essay', '{{}}', 99)")


deep: object = "x"
for _ in range(60):
    deep = [deep]
BAD_OBJECTS = [
    {"kind": "essay", "payload": {}}, {"kind": "Paragraph", "payload": {"text": "x"}}, {"kind": None, "payload": {}}, {"payload": {"text": "x"}}, {"kind": "paragraph"},
    *[{"kind": k, "payload": p} for k, p in (
        ("paragraph", {}), ("paragraph", []), ("paragraph", "x"), ("paragraph", None), ("paragraph", {"text": 1}), ("paragraph", {"text": "x", "html": "y"}), ("paragraph", {"text": deep}),
        ("paragraph", {"text": "x" * 20001}), ("paragraph", {"text": "a\x00"}), ("heading", {"text": "x"}), ("heading", {"text": "x", "level": 4}), ("heading", {"text": "x", "level": True}),
        ("heading", {"text": "x" * 301, "level": 1}), ("list", {"ordered": 1, "items": []}), ("list", {"ordered": True, "items": ["x"] * 201}), ("list", {"ordered": True, "items": [["x"]]}),
        ("equation", {"latex": ""}), ("equation", {"latex": "x" * 5001}), ("equation", {"latex": "x", "variables": [{"symbol": "x"}]}),
        ("equation", {"latex": "x", "variables": [{"symbol": "x", "meaning": "y", "z": 1}]}), ("equation", {"latex": "x", "verified": True}), ("diagram", {"labels": "x"}),
        ("diagram", {"labels": [1]}), ("graph", {"x_label": "x", "y_label": "y"}), ("graph", {"x_label": "x", "y_label": "y", "points": [{"x": 1}]}),
        *[("graph", {"x_label": "x", "y_label": "y", "points": [{"x": v, "y": 1}]}) for v in ("1", True, None, 1e13, 1e-13, 1e300)],
        ("graph", {"x_label": "x", "y_label": "y", "points": [{"x": 1, "y": 1}] * 1001}), ("code", {"code": "x"}), ("music", {"notation": "x"}), ("label", {"text": ["x"]}),
        ("list", {"ordered": True, "items": ["த" * 2000] * 6}))],  # 36 000 bytes
    *[{"kind": "paragraph", "payload": {"text": "x"}, k: v} for k, v in (
        ("title", "x" * 201), ("title", None), ("description", "x" * 2001), ("spoken_names", "x"), ("spoken_names", [""]), ("spoken_names", ["x"] * 11), ("spoken_names", ["x" * 101]),
        ("after", "x"), ("after", 1), ("id", NOWHERE), ("position", 1), ("validation", {"state": "consistent"}), ("validation_state", "consistent"), ("verdict", "verified"),
        ("provenance", {"transform": "T0"}), ("transform", "T0"), ("actor", "system"), ("source", []), ("sources", []), ("checks", []), ("air", {}), ("from_version", NOWHERE),
        ("user_id", NOWHERE), ("document_id", NOWHERE))],
]


def test_bad_objects(ann):
    d = ann.doc()
    for body in BAD_OBJECTS:
        r = ann("POST", f"/{d['id']}/objects", {"base_version": 1, **body})
        assert (r.status_code, r.json()["code"]) == (422, "validation_error"), (str(body)[:200], r.text)
    assert ann.get(d) == d


def test_places(ann):
    d = ann.doc()
    d = ann.add(d, "b")
    b = d["object_id"]
    d = ann.add(d, "a", after=None)
    d = ann.add(d, "d")
    d = ann.add(d, "c", after=b)
    assert texts(d) == ["a", "b", "c", "d"] and [o["position"] for o in d["objects"]] == [1, 2, 3, 4]
    ids = [o["id"] for o in d["objects"]]
    d = ann.post(d, "objects/order", ids=ids[::-1])
    assert texts(d) == ["d", "c", "b", "a"]
    for bad in (ids[:3], ids + [ids[0]], [*ids[:3], NOWHERE], [], [1], "x", [ids[0].upper(), *ids[1:]]):
        refused(ann("POST", f"/{d['id']}/objects/order", {"base_version": d["version"], "ids": bad}), 422, "validation_error")
    d = ann.ok("DELETE", f"/{d['id']}/objects/{b}?base_version={d['version']}")
    assert texts(d) == ["d", "c", "a"] and [o["position"] for o in d["objects"]] == [1, 2, 3]
    assert ann("DELETE", f"/{d['id']}/objects/{b}?base_version={d['version']}").status_code == 404
    assert ann.get(d) == d


def test_change_an_object(ann):
    d = ann.add(ann.doc(), "a")
    o = d["object_id"]
    d = ann.edit(d, o, payload={"text": "b"}, title="T", description="D", spoken_names=["n"])
    assert (texts(d), d["objects"][0]["title"], d["objects"][0]["description"], d["objects"][0]["spoken_names"]) == (["b"], "T", "D", ["n"])
    for bad in ({}, {"payload": {}}, {"payload": {"latex": "x"}}, {"payload": None}, {"kind": "label"}, {"verdict": "verified"}, {"validation": {}}, {"provenance": {"transform": "T0"}},
                {"position": 2}, {"document_id": NOWHERE}, {"title": None}):
        refused(ann("PATCH", f"/{d['id']}/objects/{o}", {"base_version": d["version"], **bad}), 422, "validation_error")
    refused(ann("PATCH", f"/{d['id']}/objects/{o}", {"base_version": 1, "title": "x"}), 409, "stale_base", head_version=d["version"])
    assert ann.get(d) == d


def mark(db, d, **cols) -> None:
    """As the server's own checks will, in M14: not as scribe_app."""
    db.admin(f"update scribe.objects set {', '.join(f'{k} = {v}' for k, v in cols.items())} where document_id = '{d['id']}'")


VERIFIED = {"validation_state": "'consistent'", "verdict": "'verified'", "checks": "'[{\"checker\": \"cas@1\", \"verdict\": \"verified\", \"detail\": \"d\"}]'", "transform": "'T1'",
            "source": "'[{\"id\": 1, \"span\": [0, 5]}]'", "air": "'{\"type\": \"math.equation\"}'"}
# since 0003 the database refuses an AI's object that is verified, so an AI's verdict here is another one
AI = {**VERIFIED, "transform": "'T4'", "actor": "'ai_proposal'", "validation_state": "'inconsistent'", "verdict": "'conflict'"}


def test_what_the_server_said_is_shown_and_lost_by_an_edit(ann, db):
    for what, kept in ((VERIFIED, None), (AI, "T4")):
        d = ann.add(ann.doc(words="hello"), "a")
        o = d["object_id"]
        mark(db, d, **what)
        seen = ann.get(d)["objects"][0]
        with pytest.raises(psycopg.errors.CheckViolation):
            mark(db, d, **{**VERIFIED, **AI, "validation_state": "'consistent'", "verdict": "'verified'"})
        verdict = what["verdict"].strip("'")
        assert seen["validation"] == {"state": what["validation_state"].strip("'"), "verdict": verdict, "checks": [{"checker": "cas@1", "verdict": "verified", "detail": "d"}]}
        assert seen["provenance"]["sources"] == [{"id": 1, "span": [0, 5]}]
        d = ann.edit(ann.get(d), o, spoken_names=["n"])
        d = ann.add(d, "before it", after=None)  # moved, and not changed
        assert d["objects"][1]["validation"]["verdict"] == verdict
        d = ann.edit(d, o, payload={"text": "b"})
        assert d["objects"][1]["validation"] == {"state": "not-validated", "verdict": "unchecked", "checks": []}
        assert d["objects"][1]["provenance"] == {"transform": kept, "actor": what.get("actor", "'student'").strip("'"), "sources": [{"id": 1, "span": [0, 5]}]}
        assert db.admin(f"select air from scribe.objects where id = '{o}'") == [(None,)]


def test_what_the_server_may_write_is_checked_too(ann, db):
    d = ann.add(ann.doc(words="a\U0001f3b5b"))  # four UTF-16 units, three characters
    mark(db, d, source="'[{\"id\": 1, \"span\": [0, 4]}]'")
    for source in ('[{"id": 1, "span": [0, 5]}]', '[{"id": 1, "span": [2, 1]}]', '[{"id": 1, "span": [-1, 1]}]', '[{"id": 2, "span": [0, 1]}]', '[{"id": 1}]', '["x"]', "{}",
                   '[{"id": "1", "span": [0, 1]}]', '[{"id": 1, "span": ["0", "1"]}]'):
        with pytest.raises(psycopg.errors.CheckViolation):
            mark(db, d, source=f"'{source}'")
    for cols in ({"transform": "'T5'"}, {"actor": "'teacher'"}, {"verdict": "'verified'"}, {"validation_state": "'consistent'"}, {"validation_state": "'inconsistent'", "verdict": "'verified'"},
                 {"validation_state": "'consistent'", "verdict": "'unchecked'"}, {"verdict": "'proved'"}, {"air": "'[]'"}, {"payload": "'[]'"}):
        with pytest.raises(psycopg.errors.CheckViolation):
            mark(db, d, **cols)
    for state, verdict in (("consistent", "consistent"), ("inconsistent", "conflict"), ("inconsistent", "invalid"), ("needs-review", "unchecked"), ("not-validated", "unchecked")):
        mark(db, d, validation_state=f"'{state}'", verdict=f"'{verdict}'")


# --- history ------------------------------------------------------------------------------------------------------

def test_every_change_of_objects_makes_one_version(ann):
    d = ann.add(ann.doc(words="w"), "a")
    o = d["object_id"]
    d = ann.edit(d, o, payload={"text": "b"})
    d = ann.add(d, "c")
    d = ann.post(d, "objects/order", ids=[x["id"] for x in d["objects"]][::-1])
    d = ann.ok("DELETE", f"/{d['id']}/objects/{o}?base_version={d['version']}")
    for change in ({"title": "T"}, {"favourite": True}, {"status": "ready"}):
        ann.ok("PATCH", f"/{d['id']}", {"base_version": ann.get(d)["version"], **change})
    page = ann.ok("GET", f"/{d['id']}/versions")
    assert [(v["number"], v["action"], v["object_count"]) for v in page["items"]] == [
        (6, "object_removed", 1), (5, "objects_reordered", 2), (4, "object_added", 2), (3, "object_changed", 1), (2, "object_added", 1), (1, "created", 0)]
    assert set(page["items"][0]) == {"number", "action", "object_id", "target", "title", "object_count", "created_at"} and page["next_before"] is None
    assert page["items"][0]["object_id"] == o
    v = ann.ok("GET", f"/{d['id']}/versions/4")
    assert texts(v) == ["b", "c"] and set(v) == {*page["items"][0], "objects"} and set(v["objects"][0]) == set(d["objects"][0])
    first = ann.ok("GET", f"/{d['id']}/versions?limit=4")
    assert first["next_before"] == 3 and [v["number"] for v in ann.ok("GET", f"/{d['id']}/versions?limit=4&before=3")["items"]] == [2, 1]
    for n in ("0", "7", "x", "-1", "1.0", "١", "99999999999"):
        assert ann("GET", f"/{d['id']}/versions/{n}").status_code == 404
    for q in ("limit=0", "limit=101", "before=0", "before=x", "x=1"):
        refused(ann("GET", f"/{d['id']}/versions?{q}"), 422, "validation_error")


def test_restore_makes_a_new_version(ann):
    d = ann.add(ann.doc(words="w"), "a")
    o = d["object_id"]
    d = ann.edit(d, o, payload={"text": "b"})
    d = ann.add(d, "c")
    before = [ann.ok("GET", f"/{d['id']}/versions/{n}") for n in (1, 2, 3, 4)]
    d = ann.post(d, "versions/2/restore")
    assert texts(d) == ["a"] and d["objects"][0]["id"] == o and d["history"]["number"] == 5 and d["words"][0]["text"] == "w"
    assert [ann.ok("GET", f"/{d['id']}/versions/{n}") for n in (1, 2, 3, 4)] == before
    v = ann.ok("GET", f"/{d['id']}/versions/5")
    assert (v["action"], v["target"], texts(v)) == ("restored", 2, ["a"])
    refused(ann("POST", f"/{d['id']}/versions/3/restore", {"base_version": 1}), 409, "stale_base", head_version=d["version"])
    assert ann("POST", f"/{d['id']}/versions/9/restore", {"base_version": d["version"]}).status_code == 404
    assert texts(ann.post(d, "undo")) == ["b", "c"]  # a restore is undone like any edit


def test_undo_and_redo(ann):
    d = ann.doc()
    refused(ann("POST", f"/{d['id']}/undo", {"base_version": 1}), 409, "nothing_to_undo")
    refused(ann("POST", f"/{d['id']}/redo", {"base_version": 1}), 409, "nothing_to_redo")
    for t in "abc":
        d = ann.add(d, t)
    ids = [o["id"] for o in d["objects"]]
    seen = []
    for what, want, can in (("undo", "ab", (True, True)), ("undo", "a", (True, True)), ("redo", "ab", (True, True)), ("undo", "a", (True, True)), ("undo", "", (False, True)),
                            ("redo", "a", (True, True)), ("redo", "ab", (True, True)), ("redo", "abc", (True, False))):
        d = ann.post(d, what)
        assert ("".join(texts(d)), (d["history"]["can_undo"], d["history"]["can_redo"])) == (want, can), (what, want)
        assert [o["id"] for o in d["objects"]] == ids[:len(want)]  # the same objects, not new ones
        seen.append(d["history"]["number"])
    assert seen == list(range(5, 13))  # nothing is rewritten: each is one more version
    refused(ann("POST", f"/{d['id']}/redo", {"base_version": d["version"]}), 409, "nothing_to_redo")
    d = ann.post(ann.post(d, "undo"), "undo")
    d = ann.add(d, "X")  # a new edit: nothing left to redo, and the undone states stay in the history
    assert texts(d) == ["a", "X"] and d["history"]["can_redo"] is False
    refused(ann("POST", f"/{d['id']}/redo", {"base_version": d["version"]}), 409, "nothing_to_redo")
    d = ann.post(d, "undo")
    assert texts(d) == ["a"]
    d = ann.post(d, "undo")
    assert texts(d) == [] and d["history"]["can_undo"] is False
    assert texts(ann.post(d, "versions/4/restore")) == ["a", "b", "c"]


def test_what_is_not_undone(ann):
    d = ann.add(ann.doc(words="one"), "a")
    ann.ok("PATCH", f"/{d['id']}", {"base_version": d["version"], "title": "T", "subject": "music", "language": "ta", "status": "ready", "favourite": True})
    d = ann.ok("POST", f"/{d['id']}/words", {"base_version": d["version"] + 1, "text": "two", "language": "en"})
    assert d["history"]["can_undo"]
    d = ann.post(d, "undo")
    assert texts(d) == [] and [w["text"] for w in d["words"]] == ["one", "two"]
    assert (d["title"], d["subject"], d["language"], d["status"], d["favourite"]) == ("T", "music", "ta", "ready", True)
    d = ann.post(ann.ok("PATCH", f"/{d['id']}", {"base_version": d["version"], "title": "U"}), "redo")  # and it does not end a redo
    assert texts(d) == ["a"] and d["title"] == "U"


def test_history_brings_back_no_verdict_and_no_authorship(ann, db):
    """Undo, redo, restore and duplicate: the words of an AI stay marked, and what was verified is to be checked again."""
    d = ann.add(ann.doc(words="hello"), "a")
    mark(db, d, **AI)
    d = ann.add(ann.get(d), "b")  # its version holds the verdict
    assert ann.ok("GET", f"/{d['id']}/versions/3")["objects"][0]["validation"]["verdict"] == "conflict"
    d = ann.add(d, "c")
    copy = ann.post(d, "duplicate")
    for now in (ann.post(d, "undo"), ann.post(ann.get(d), "redo"), ann.post(ann.get(d), "versions/3/restore"), copy):
        o = now["objects"][0]
        assert o["validation"] == {"state": "not-validated", "verdict": "unchecked", "checks": []}
        assert o["provenance"] == {"transform": "T4", "actor": "ai_proposal", "sources": [{"id": 1, "span": [0, 5]}]}
    assert db.admin(f"select air->>'type' from scribe.objects where document_id = '{copy['id']}' and position = 1") == [("math.equation",)]  # unchanged content keeps its node


def test_a_version_cannot_be_changed_by_anyone(ann, db):
    d = ann.add(ann.doc())
    for sql in ("update scribe.versions set snapshot = '[]'", "update scribe.versions set action = 'created'", "delete from scribe.versions"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            db.admin(f"{sql} where document_id = '{d['id']}'")  # a superuser
    for verb in ("PATCH", "PUT", "DELETE"):
        assert ann(verb, f"/{d['id']}/versions/1", {}).status_code == 405


def test_the_history_is_bounded(ann, db):
    d = ann.add(ann.doc(), "0")
    o = d["object_id"]
    for i in range(1, 105):
        d = ann.edit(d, o, payload={"text": str(i)})
    numbers = [r[0] for r in db.admin(f"select number from scribe.versions where document_id = '{d['id']}' order by 1")]
    assert numbers == list(range(7, 107)) and len(numbers) == models.MAX_VERSIONS and d["history"]["number"] == 106
    assert ann("GET", f"/{d['id']}/versions/6").status_code == 404
    with psycopg.connect(db.app_url) as c:  # the app may delete what is outside the window, which is gone already, and nothing inside
        c.execute("select set_config('scribe.user_id', %s, true)", (ann.id,))
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            c.execute("delete from scribe.versions where document_id = %s and number = 7", (d["id"],))
    n = 0
    while d["history"]["can_undo"]:  # each undo is a version too and pushes an old one out
        d, n = ann.post(d, "undo"), n + 1
    assert n >= 49 and d["history"]["can_redo"]
    refused(ann("POST", f"/{d['id']}/undo", {"base_version": d["version"]}), 409, "nothing_to_undo")
    d = ann.post(d, "redo")
    assert db.admin(f"select count(*) from scribe.versions where document_id = '{d['id']}'") == [(100,)]


def test_the_history_is_bounded_in_bytes(ann, db):
    d = ann.doc()
    for _ in range(14):
        d = ann.add(d, "x" * 20000)
    for i in range(20):
        d = ann.edit(d, d["objects"][0]["id"], title=str(i))
    n, total = db.admin(f"select count(*), sum(bytes) from scribe.versions where document_id = '{d['id']}'")[0]
    assert total <= models.MAX_HISTORY_BYTES and 8 <= n < 35 and d["history"]["can_undo"]


def test_duplicate(ann):
    d = ann.add(ann.add(ann.doc("Original", "music", language="ta", words=" w1 "), "a"), "b")
    d = ann.ok("POST", f"/{d['id']}/words", {"base_version": d["version"], "text": " w2 ", "language": "hi"})
    ann.ok("PATCH", f"/{d['id']}", {"base_version": d["version"], "favourite": True, "status": "ready"})
    d = ann.get(d)
    c = ann.post(d, "duplicate")
    assert (c["title"], c["subject"], c["language"], c["favourite"], c["status"], c["version"], c["deleted_at"]) == ("Original copy", "music", "ta", False, "draft", 1, None)
    assert [(w["seq"], w["text"], w["language"]) for w in c["words"]] == [(1, " w1 ", "ta"), (2, " w2 ", "hi")] and texts(c) == ["a", "b"]
    assert not {o["id"] for o in c["objects"]} & {o["id"] for o in d["objects"]} and c["history"] == {"number": 1, "can_undo": False, "can_redo": False}
    ann.edit(c, c["objects"][0]["id"], payload={"text": "changed"})
    assert ann.get(d) == d and ann.post(d, "duplicate", title="Mine")["title"] == "Mine"
    assert ann.post(ann.ok("PATCH", f"/{d['id']}", {"base_version": d["version"], "title": "x" * 200}), "duplicate")["title"] == "x" * 195 + " copy"
    refused(ann("POST", f"/{d['id']}/duplicate", {"base_version": 1}), 409, "stale_base")
    for bad in ({"title": ""}, {"subject": "physics"}, {"user_id": NOWHERE}):
        refused(ann("POST", f"/{d['id']}/duplicate", {"base_version": d["version"], **bad}), 422, "validation_error")


# --- limits -----------------------------------------------------------------------------------------------------------

def test_limits(ann, bea, db):
    d = ann.doc()
    db.admin(f"insert into scribe.objects (user_id, document_id, kind, payload, position) select '{ann.id}', '{d['id']}', 'label', '{{\"text\": \"x\"}}', n from generate_series(1, 199) n")
    d = ann.add(d)
    refused(ann("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "paragraph", "payload": {"text": "x"}}), 422, "limit_reached", limit="objects", max=200)
    w = ann.doc()
    db.admin(f"insert into scribe.document_words (user_id, document_id, text) select '{ann.id}', '{w['id']}', 'x' from generate_series(1, 100)")
    refused(ann("POST", f"/{w['id']}/words", {"base_version": 1, "text": "x", "language": "en"}), 422, "limit_reached", limit="words")
    w = ann.doc()
    db.admin(f"insert into scribe.document_words (user_id, document_id, text) select '{ann.id}', '{w['id']}', repeat('x', 20000) from generate_series(1, 10)")
    refused(ann("POST", f"/{w['id']}/words", {"base_version": 1, "text": "x", "language": "en"}), 422, "limit_reached", limit="words")
    w = ann.doc()
    for _ in range(25):
        w = ann.add(w, "x" * 20000)
    r = ann("POST", f"/{w['id']}/objects", {"base_version": w["version"], "kind": "paragraph", "payload": {"text": "x" * 20000}})
    refused(r, 422, "limit_reached", limit="bytes", max=524288)
    assert ann.get(w) == {k: v for k, v in w.items() if k != "object_id"}
    db.admin(f"insert into scribe.documents (user_id, title, subject) select '{ann.id}', 'x', 'music' from generate_series(1, {499 - 4})")
    with ThreadPoolExecutor(6) as pool:  # one more fits, whoever is first
        codes = sorted(pool.map(lambda _: ann("POST", "", {"title": "x", "subject": "physics"}).status_code, range(6)))
    assert codes == [201] + [422] * 5 and db.admin(f"select count(*) from scribe.documents where user_id = '{ann.id}'") == [(500,)]
    refused(ann("POST", "", {"title": "x", "subject": "physics"}), 422, "limit_reached", limit="documents", max=500)
    refused(ann("POST", f"/{d['id']}/duplicate", {"base_version": d["version"]}), 422, "limit_reached", limit="documents")
    assert bea("POST", "", {"title": "x", "subject": "physics"}).status_code == 201


# --- at the same time ---------------------------------------------------------------------------------------------------

def together(n, work) -> list:
    gate = threading.Barrier(n)

    def go(i):
        gate.wait()
        return work(i)
    with ThreadPoolExecutor(n) as pool:
        return list(pool.map(go, range(n)))


def one_wins(results, head):
    assert sorted(r.status_code for r in results) == [200] + [409] * (len(results) - 1) or sorted(r.status_code for r in results) == [201] + [409] * (len(results) - 1), \
        [r.text for r in results]
    assert all(r.json()["head_version"] == head for r in results if r.status_code == 409)


def test_changes_on_one_base_one_wins(ann):
    d = ann.add(ann.add(ann.add(ann.doc())))
    ids = [o["id"] for o in d["objects"]]
    works = [
        lambda v, i: ann("PATCH", f"/{d['id']}", {"base_version": v, "title": f"t{i}"}),
        lambda v, i: ann("PATCH", f"/{d['id']}/objects/{ids[i % 3]}", {"base_version": v, "payload": {"text": f"t{i}"}}),  # different objects too
        lambda v, i: ann("POST", f"/{d['id']}/objects/order", {"base_version": v, "ids": ids[i % 3:] + ids[:i % 3]}),
        lambda v, i: ann("POST", f"/{d['id']}/objects", {"base_version": v, "kind": "paragraph", "payload": {"text": f"n{i}"}}),
        lambda v, i: ann("POST", f"/{d['id']}/words", {"base_version": v, "text": f"w{i}", "language": "en"}),
        lambda v, i: ann("POST", f"/{d['id']}/{'undo' if i % 2 else 'versions/2/restore'}", {"base_version": v}),
        lambda v, i: ann("POST", f"/{d['id']}/bin", {"base_version": v}) if i % 2 else ann("PATCH", f"/{d['id']}", {"base_version": v, "favourite": True}),
    ]
    for work in works:
        v = ann.get(d)["version"]
        one_wins(together(8, lambda i: work(v, i)), v + 1)
        now = ann.get(d)
        assert now["version"] == v + 1 and [o["position"] for o in now["objects"]] == list(range(1, len(now["objects"]) + 1))


def test_duplicate_while_it_is_deleted(ann, db):
    for _ in range(5):
        d = ann.add(ann.doc(words="w"), "a")
        v = d["version"]

        def work(i):
            if i == 0:
                b = ann.post(d, "bin")
                return ann("DELETE", f"/{d['id']}?base_version={b['version']}")
            return ann("POST", f"/{d['id']}/duplicate", {"base_version": v})
        results = together(5, work)
        assert results[0].status_code == 200
        for r in results[1:]:  # whole, or not at all
            assert r.status_code in (201, 404, 409), r.text
            assert r.status_code != 201 or (texts(r.json()) == ["a"] and [w["text"] for w in r.json()["words"]] == ["w"])
    assert db.admin(f"select count(*) from scribe.documents where user_id = '{ann.id}' and not exists (select 1 from scribe.versions v where v.document_id = documents.id)") == [(0,)]


def test_duplicate_waits_for_the_delete_and_the_delete_for_the_duplicate(ann, db):
    """The same race made certain, from both sides."""
    d = ann.add(ann.doc(), "a")
    b = ann.post(d, "bin")
    with psycopg.connect(db.app_url) as other:
        other.execute("select set_config('scribe.user_id', %s, true)", (ann.id,))
        other.execute("delete from scribe.documents where id = %s", (d["id"],))
        got: list = []
        t = threading.Thread(target=lambda: got.append(ann("POST", f"/{d['id']}/duplicate", {"base_version": b["version"]})))
        t.start()
        t.join(0.6)
        assert t.is_alive(), "it did not wait, so this shows nothing"
        other.commit()
        t.join(10)
    refused(got[0], 404, "not_found")
    d = ann.post(ann.add(ann.doc(), "a"), "bin")
    with psycopg.connect(db.app_url) as other:
        other.execute("select set_config('scribe.user_id', %s, true)", (ann.id,))
        other.execute("select 1 from scribe.documents where id = %s for share", (d["id"],))  # as a duplicate holds it
        got = []
        t = threading.Thread(target=lambda: got.append(ann("DELETE", f"/{d['id']}?base_version={d['version']}")))
        t.start()
        t.join(0.6)
        assert t.is_alive()
        other.commit()
        t.join(10)
    assert got[0].status_code == 200


def test_the_same_create_many_times_at_once(ann, db):
    for path, body in (("", {"title": "x", "subject": "physics", "words": "w"}), ("dup", {"base_version": 1}), ("obj", {"base_version": 1, "kind": "label", "payload": {"text": "x"}})):
        base = ann.doc()
        path = {"": "", "dup": f"/{base['id']}/duplicate", "obj": f"/{base['id']}/objects"}[path]
        before = db.admin(f"select count(*) from scribe.documents where user_id = '{ann.id}'")[0][0]
        key = str(uuid4())
        results = together(12, lambda i: ann("POST", path, body, key=key))
        assert sorted(r.status_code for r in results) == [200] * 11 + [201], [r.text for r in results]
        assert len({r.text for r in results}) == 1
        assert db.admin(f"select count(*) from scribe.documents where user_id = '{ann.id}'")[0][0] == before + (0 if "objects" in path else 1)
    assert len(ann.get(base)["objects"]) == 1


def test_a_create_waits_for_the_first_and_takes_over_if_it_fails(ann, db):
    ann.list()
    for outcome, status in (("rollback", 201), ("commit", 409)):  # committed by someone with another request
        key = str(uuid4())
        with psycopg.connect(db.app_url) as other:
            other.execute("select set_config('scribe.user_id', %s, true)", (ann.id,))
            other.execute("insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) values (%s, %s, 'x', %s)", (ann.id, key, uuid4()))
            got: list = []
            t = threading.Thread(target=lambda: got.append(ann("POST", "", {"title": "x", "subject": "physics"}, key=key)))
            t.start()
            t.join(0.6)
            assert t.is_alive()
            getattr(other, outcome)()
            t.join(10)
        assert got[0].status_code == status, got[0].text


def test_what_is_read_belongs_together(ann):
    """A reader never sees the version of one moment with the objects of another."""
    d = ann.add(ann.doc(), "0")
    o, stop, wrong = d["object_id"], threading.Event(), []

    def write():
        now = d
        for i in range(1, 40):
            now = ann.edit(now, o, payload={"text": str(i)})
        stop.set()

    def look(_):
        while not stop.is_set():
            r = ann.get(d)
            if r["version"] - 2 != int(texts(r)[0]) or r["history"]["number"] != r["version"]:
                wrong.append((r["version"], texts(r)))
    t = threading.Thread(target=write)
    t.start()
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(look, range(3)))
    t.join()
    assert wrong == []


# --- the database's own errors ---------------------------------------------------------------------------------------------

def test_an_unexpected_database_error_says_nothing(ann, db, caplog):
    d = ann.doc()
    db.admin("alter table scribe.documents add constraint surprise check (title <> 'my-secret-title')")
    try:
        r = ann("PATCH", f"/{d['id']}", {"base_version": 1, "title": "my-secret-title"})
    finally:
        db.admin("alter table scribe.documents drop constraint surprise")
    refused(r, 500, "internal_error")
    assert "my-secret-title" not in r.text + caplog.text and "surprise" not in r.text
    assert ann.get(d) == d


def test_cors_for_the_document_calls(api):
    c = TestClient(app)
    ask = {"Origin": "http://localhost:3000", "Access-Control-Request-Headers": "authorization,content-type,idempotency-key"}
    for verb in ("GET", "POST", "PATCH", "DELETE"):
        assert c.options("/api/v1/documents/x", headers={**ask, "Access-Control-Request-Method": verb}).status_code == 200
    assert c.options("/api/v1/documents", headers={**ask, "Origin": "https://evil.example", "Access-Control-Request-Method": "POST"}).status_code == 400


def test_ids_are_uuids_made_here(ann):
    d = ann.add(ann.doc())
    assert UUID(d["id"]).version == UUID(d["object_id"]).version == 4
