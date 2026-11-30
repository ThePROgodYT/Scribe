"""/api/v1 over HTTP on a real PostgreSQL: the user, preferences, first sign-in, isolation, readiness."""
from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api_v1.routes import Api
from app.api_v1.settings import Settings
from app.main import app
from tests.tokens_kit import bearer, settings

A = "a0000000-0000-4000-8000-00000000000a"
B = "b0000000-0000-4000-8000-00000000000b"
DEFAULTS = {"appearance": "light", "density": "comfortable", "high_contrast": False, "reduced_motion": False, "larger_text": False, "spoken_feedback": False,
            "speech_rate": 1, "input_language": "en", "output_language": "en", "interface_language": "en", "semantic_lock": True, "knowledge_graph_visible": True}


@pytest.fixture
def api(db):
    app.state.api_v1 = Api(settings(database_url=db.app_url), pool_size=2)
    yield TestClient(app, raise_server_exceptions=False)
    app.state.api_v1.close()
    app.state.api_v1 = None


def me(c, who=A):
    return c.get("/api/v1/me", headers=bearer(who))


def prefs(c, who=A):
    return c.get("/api/v1/me/preferences", headers=bearer(who)).json()


def patch(c, path, body, who=A, **kw):
    return c.patch(f"/api/v1/{path}", json=body, headers={**bearer(who), **kw})


def test_first_call_makes_the_user(api, db):
    r = me(api)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    u = r.json()
    assert set(u) == {"id", "email", "display_name", "version", "created_at", "updated_at"}
    assert (u["id"], u["email"], u["display_name"], u["version"]) == (A, "ann@example.org", None, 1)
    assert me(api).json() == u and u["created_at"].endswith("+00:00")
    p = prefs(api)
    assert {k: p[k] for k in DEFAULTS} == DEFAULTS and p["version"] == 1 and set(p) == {*DEFAULTS, "version", "updated_at"}
    assert db.admin("select count(*) from scribe.users") == db.admin("select count(*) from scribe.user_preferences") == [(1,)]


def test_preferences_come_first_just_as_well(api, db):
    assert prefs(api)["version"] == 1
    assert db.admin("select count(*) from scribe.users") == [(1,)]


def test_the_email_is_not_stored(api, db):
    me(api)
    assert "ann@example.org" not in str(db.admin("select u::text from scribe.users u"))


def test_concurrent_first_sign_in(db):
    app.state.api_v1 = Api(settings(database_url=db.app_url), pool_size=10)
    try:
        c = TestClient(app, raise_server_exceptions=False)
        for _ in range(5):
            who, gate = str(uuid4()), threading.Barrier(16)

            def call(i):
                gate.wait()
                return c.get("/api/v1/me" if i % 2 else "/api/v1/me/preferences", headers=bearer(who)).status_code

            with ThreadPoolExecutor(16) as pool:
                assert set(pool.map(call, range(16))) == {200}
            assert db.admin(f"select count(*) from scribe.users where id = '{who}'") == db.admin(
                f"select count(*) from scribe.user_preferences where user_id = '{who}'") == [(1,)]
    finally:
        app.state.api_v1.close()
        app.state.api_v1 = None


def test_first_sign_in_waits_for_the_other_one(db):
    """The race made certain: the other call has inserted the row and not yet committed, and then commits or fails."""
    import psycopg
    for outcome in ("commit", "rollback"):
        app.state.api_v1 = Api(settings(database_url=db.app_url), pool_size=2)
        try:
            c, who, got = TestClient(app, raise_server_exceptions=False), str(uuid4()), []
            with psycopg.connect(db.app_url) as other:
                other.execute("select set_config('scribe.user_id', %s, true)", (who,))
                other.execute("insert into scribe.users (id) values (%s)", (who,))
                t = threading.Thread(target=lambda: got.append(me(c, who).status_code))
                t.start()
                t.join(0.7)
                assert t.is_alive(), "it did not wait, so this shows nothing"
                getattr(other, outcome)()
                t.join(10)
            assert got == [200], outcome
            assert db.admin(f"select count(*) from scribe.users where id = '{who}'") == [(1,)]
        finally:
            app.state.api_v1.close()
            app.state.api_v1 = None


def test_patch_user(api):
    me(api)
    r = patch(api, "me", {"base_version": 1, "display_name": "  Ann அனு "})
    assert r.status_code == 200 and r.json()["display_name"] == "Ann அனு" and r.json()["version"] == 2
    assert me(api).json() == r.json()
    assert patch(api, "me", {"base_version": 2, "display_name": None}).json()["display_name"] is None
    for ok in ("O'Brien; drop table users --", "क्\u200dष", "张", "x" * 100):
        v = me(api).json()["version"]
        assert patch(api, "me", {"base_version": v, "display_name": ok}).json()["display_name"] == ok


def test_patch_preferences(api):
    r = patch(api, "me/preferences", {"base_version": 1, "appearance": "dark", "speech_rate": 1.25, "input_language": "ta", "semantic_lock": False})
    assert r.status_code == 200
    p = r.json()
    assert (p["appearance"], p["speech_rate"], p["input_language"], p["semantic_lock"], p["density"], p["version"]) == ("dark", 1.25, "ta", False, "comfortable", 2)
    assert prefs(api) == p
    changed = {"appearance": "system", "density": "compact", "high_contrast": True, "reduced_motion": True, "larger_text": True, "spoken_feedback": True,
               "speech_rate": 0.75, "input_language": "hi", "output_language": "te", "interface_language": "ml", "semantic_lock": True, "knowledge_graph_visible": False}
    p = patch(api, "me/preferences", {"base_version": 2, **changed}).json()
    assert {k: p[k] for k in changed} == changed
    for lang in ("en", "ta", "hi", "te", "ml", "kn"):
        assert patch(api, "me/preferences", {"base_version": prefs(api)["version"], "output_language": lang}).status_code == 200


def test_stale_version(api):
    assert patch(api, "me/preferences", {"base_version": 1, "density": "compact"}).status_code == 200
    for base in (1, 3, 999):
        r = patch(api, "me/preferences", {"base_version": base, "density": "comfortable"})
        assert (r.status_code, r.json()["code"], r.json()["head_version"]) == (409, "stale_base", 2)
        assert r.headers["content-type"] == "application/problem+json"
    assert prefs(api)["density"] == "compact"
    patch(api, "me", {"base_version": 1, "display_name": "x"})
    r = patch(api, "me", {"base_version": 1, "display_name": "y"})
    assert (r.status_code, r.json()["head_version"]) == (409, 2)


def test_two_edits_at_once_one_wins(api):
    prefs(api)
    with ThreadPoolExecutor(8) as pool:
        codes = sorted(pool.map(lambda i: patch(api, "me/preferences", {"base_version": 1, "speech_rate": 1.5}).status_code, range(8)))
    assert codes == [200] + [409] * 7 and prefs(api)["version"] == 2


@pytest.mark.parametrize("path,body", [
    *[("me", b) for b in (
        {}, [], None, "x", {"base_version": 1}, {"display_name": "x"}, {"base_version": "1", "display_name": "x"}, {"base_version": True, "display_name": "x"},
        {"base_version": 1.5, "display_name": "x"}, {"base_version": 0, "display_name": "x"}, {"base_version": -1, "display_name": "x"},
        {"base_version": 2**31, "display_name": "x"}, {"base_version": None, "display_name": "x"},
        *[{"base_version": 1, "display_name": v} for v in ("", "   ", "x" * 101, "a\x00b", "a\nb", "a\u202eb", 1, ["x"], {"a": 1}, True)],
        *[{"base_version": 1, "display_name": "x", k: v} for k, v in (("id", B), ("user_id", B), ("version", 9), ("email", "x@y"), ("deleted_at", None),
                                                                        ("created_at", "now"), ("role", "admin"), ("", 1), ("Display_Name", "x"))])],
    *[("me/preferences", {"base_version": 1, k: v}) for k, v in (
        ("appearance", "blue"), ("appearance", None), ("appearance", ["dark"]), ("density", "Compact"), ("high_contrast", 1), ("high_contrast", "true"),
        ("high_contrast", None), ("speech_rate", 2), ("speech_rate", "1"), ("speech_rate", True), ("speech_rate", 1e308), ("speech_rate", 0),
        ("input_language", "English"), ("input_language", "fr"), ("output_language", ""), ("interface_language", "en "), ("semantic_lock", "yes"),
        ("user_id", B), ("id", B), ("version", 3), ("updated_at", "x"), ("unknown", 1))],
    ("me/preferences", {"base_version": 1}),
], ids=lambda _: "")
def test_bad_bodies(api, db, path, body):
    r = patch(api, path, body)
    assert (r.status_code, r.json()["code"]) == (422, "validation_error"), r.text
    assert set(r.json()) >= {"type", "title", "status", "detail", "code"}
    assert db.admin("select count(*) from scribe.users where display_name is not null or version > 1") == [(0,)]
    assert db.admin("select count(*) from scribe.user_preferences where version > 1") == [(0,)]


@pytest.mark.parametrize("content,kind", [(b"{", "application/json"), (b"", "application/json"), (b'{"base_version":1,"display_name":"x","display_name":"y"}', "application/json"),
                                          (b'{"base_version":NaN,"display_name":"x"}', "application/json"), (b"[" * 9000, "application/json"), (b"\xff", "application/json"),
                                          (b'{"base_version":1,"display_name":"\\ud800"}', "application/json"),
                                          (b'{"base_version":1,"display_name":"x"}', "text/plain"), (b'{"base_version":1,"display_name":"x"}', "")])
def test_bad_json(api, content, kind):
    r = api.patch("/api/v1/me", content=content, headers={**bearer(A), **({"content-type": kind} if kind else {})})
    assert (r.status_code, r.json()["code"]) == (422, "validation_error")


def test_a_bad_value_is_never_quoted(api):
    for path, body in (("me", {"base_version": 1, "display_name": "s3cret\nx"}), ("me/preferences", {"base_version": 1, "appearance": "s3cret"})):
        assert "s3cret" not in patch(api, path, body).text


def test_too_large(api):
    assert patch(api, "me", {"base_version": 1, "display_name": "x" * 1_100_000}).status_code == 413


def test_unknown_paths_and_methods(api):
    for path in ("/api/v1", "/api/v1/nope", "/api/v1/users", f"/api/v1/users/{B}", f"/api/v1/me/{B}", "/api/v1/documents"):
        assert api.get(path, headers=bearer(A)).json()["code"] == "not_found"
    for verb in ("post", "put", "delete"):
        assert getattr(api, verb)("/api/v1/me", headers=bearer(A)).status_code == 405


# --- one user and another ---------------------------------------------------------------------------

def test_a_user_sees_and_changes_only_themselves(api, db):
    me(api, B), prefs(api, B)
    patch(api, "me", {"base_version": 1, "display_name": "Bea"}, B)
    before = db.admin(f"select * from scribe.users u join scribe.user_preferences p on p.user_id = u.id where u.id = '{B}'")
    for extra in ({}, {"X-User-Id": B}, {"X-Scribe-User": B}, {"X-Forwarded-User": B}, {"apikey": B}, {"Prefer": f"sub={B}"}, {"Cookie": f"user_id={B}"}):
        assert api.get(f"/api/v1/me?id={B}&user_id={B}&sub={B}", headers={**bearer(A), **extra}).json()["id"] == A
        v = me(api).json()["version"]
        assert patch(api, f"me?id={B}&user_id={B}", {"base_version": v, "display_name": "Ann"}, A, **extra).json()["id"] == A
        assert patch(api, f"me/preferences?user_id={B}", {"base_version": prefs(api)["version"], "density": "compact"}, A, **extra).status_code == 200
    assert db.admin(f"select * from scribe.users u join scribe.user_preferences p on p.user_id = u.id where u.id = '{B}'") == before
    assert me(api, B).json()["display_name"] == "Bea" and prefs(api, B)["density"] == "comfortable"


def test_forged_subjects_make_no_user(api, db):
    for bad in ("", "x", B.upper(), f"{B}' or true --", "00000000-0000-0000-0000-000000000000", f"{B} "):
        assert api.get("/api/v1/me", headers=bearer(bad)).status_code == 401
    for kw in ({"role": "service_role"}, {"role": "anon"}, {"aud": "anon"}, {"iss": "https://evil.example"}, {"exp": 1}, {"is_anonymous": True}):
        assert api.get("/api/v1/me", headers=bearer(B, **kw)).status_code == 401
        assert patch_raw(api, kw) == 401
    assert db.admin("select count(*) from scribe.users") == [(0,)]


def patch_raw(c, kw):
    return c.patch("/api/v1/me", json={"base_version": 1, "display_name": "x"}, headers=bearer(B, **kw)).status_code


def test_many_users_at_once_never_mix(api):
    users = [str(uuid4()) for _ in range(6)]
    for u in users:
        me(api, u)
        assert patch(api, "me", {"base_version": 1, "display_name": u}, u).status_code == 200

    def work(i):
        u = users[i % 6]
        if i % 5 == 0:  # a failing request between the others, on the same few connections
            assert patch(api, "me", {"base_version": 99, "display_name": "x"}, u).status_code == 409
        r = me(api, u)
        if r.status_code == 503:
            assert r.json()["code"] == "busy"
            return None
        assert (r.json()["id"], r.json()["display_name"]) == (u, u)
        return u

    with ThreadPoolExecutor(12) as pool:
        assert set(pool.map(work, range(120))) >= set(users)


def test_a_closed_account_is_refused_and_not_made_again(api, db):
    me(api), prefs(api)
    db.admin(f"update scribe.users set deleted_at = now() where id = '{A}'")
    for r in (me(api), api.get("/api/v1/me/preferences", headers=bearer(A)), patch(api, "me", {"base_version": 1, "display_name": "x"}),
              patch(api, "me/preferences", {"base_version": 1, "density": "compact"})):
        assert (r.status_code, r.json()["code"]) == (403, "account_closed")
    assert db.admin("select count(*), count(deleted_at) from scribe.users") == [(1, 1)]
    assert db.admin("select density from scribe.user_preferences") == [("comfortable",)]
    assert me(api, B).status_code == 200


def test_an_unexpected_database_error_says_nothing(api, db, caplog):
    caplog.set_level(logging.DEBUG)
    me(api)
    db.admin("alter table scribe.users add constraint surprise check (display_name <> 'my-secret-name')")
    r = patch(api, "me", {"base_version": 1, "display_name": "my-secret-name"})
    assert (r.status_code, r.json()["code"]) == (500, "internal_error")
    assert "my-secret-name" not in r.text + caplog.text and "surprise" not in r.text
    assert me(api).status_code == 200


def test_dev_sign_in_end_to_end(db):
    app.state.api_v1 = Api(Settings(database_url=db.app_url, dev_auth=True, production=False))
    try:
        c = TestClient(app, raise_server_exceptions=False)
        t = c.post("/api/v1/auth/dev/sign-in", json={"email": "ann@example.org"}).json()
        h = {"Authorization": f"Bearer {t['access_token']}"}
        assert c.get("/api/v1/me", headers=h).json()["id"] == t["user"]["id"]
        app.state.api_v1.close()
        app.state.api_v1 = Api(settings(database_url=db.app_url))  # switched off: the token is worth nothing
        assert c.get("/api/v1/me", headers=h).status_code == 401
    finally:
        app.state.api_v1.close()
        app.state.api_v1 = None


# --- readiness ---------------------------------------------------------------------------------------

def test_ready(api, db):
    r = api.get("/api/v1/ready")
    assert r.status_code == 200 and r.json() == {"status": "ready", "checks": {"database": "ok", "role": "ok", "migrations": "ok", "row_security": "ok", "auth": "ok"}}


@pytest.mark.parametrize("sql,check", [
    ("alter table scribe.users disable row level security", "row_security"), ("alter table scribe.user_preferences no force row level security", "row_security"),
    ("create table scribe.forgotten (id int)", "row_security"), ("update scribe.alembic_version set version_num = '0000'", "migrations"),
    ("delete from scribe.alembic_version", "migrations"),
])
def test_not_ready(api, db, sql, check):
    db.admin(sql)
    r = api.get("/api/v1/ready")
    assert (r.status_code, r.json()["code"]) == (503, "not_ready")
    assert r.json()["checks"][check] != "ok" and "forgotten" not in r.text


def test_not_migrated_and_wrong_role(pg_server):
    name = "empty_scribe"
    pg_server.create_empty(name)
    try:
        for url, checks, code in ((pg_server.app_url(name), {"migrations": "not applied"}, "not_ready"),
                                  (pg_server.owner_url(name), {"role": "unsafe"}, "not_configured")):
            app.state.api_v1 = Api(settings(database_url=url))
            c = TestClient(app, raise_server_exceptions=False)
            r = c.get("/api/v1/ready")
            assert r.status_code == 503 and r.json()["checks"].items() >= checks.items()
            assert c.get("/api/v1/me", headers=bearer(A)).json()["code"] == code
            app.state.api_v1.close()
    finally:
        app.state.api_v1 = None
        pg_server.drop(name)
