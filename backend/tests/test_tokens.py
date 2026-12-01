from __future__ import annotations

import base64
import json
import logging
import os
from pathlib import Path

import pytest

from app.trust.canonical import canonical
from app.trust.keys import AUDIT, POLICY, KeyError_, Signer, b64url, load_signer, unb64url

from .kit import BY, SECRET, Kit, insert, refused


@pytest.fixture
def kit(tmp_path):
    return Kit(tmp_path)


def claims_of(token):
    return json.loads(unb64url(token.split(".")[1]))


def forge(signer, claims, purpose=POLICY, raw=None):
    payload = raw if raw is not None else canonical(claims).encode()
    return f"v1.{b64url(payload)}.{b64url(signer.sign(purpose, payload))}"


# Every exam call, with a body that would otherwise be fine, and who may make it.
def calls(s):
    sid, q, d = s["id"], "q1", s["questions"][0]["document_id"]
    return [
        ("GET", f"/exam-sessions/{sid}", None, "both"),
        ("PATCH", f"/exam-sessions/{sid}/paper", {**BY, "title": "T"}, "examiner"),
        ("POST", f"/exam-sessions/{sid}/questions", {**BY, "text": "t", "module": "maths"}, "examiner"),
        ("PATCH", f"/exam-sessions/{sid}/questions/{q}", {**BY, "text": "t"}, "examiner"),
        ("POST", f"/exam-sessions/{sid}/questions/{q}:remove", BY, "examiner"),
        ("POST", f"/exam-sessions/{sid}/questions/{q}:approve", BY, "examiner"),
        ("POST", f"/exam-sessions/{sid}:start", BY, "examiner"),
        ("POST", f"/exam-sessions/{sid}:pause", {**BY, "reason": "r"}, "examiner"),
        ("POST", f"/exam-sessions/{sid}:resume", BY, "examiner"),
        ("POST", f"/exam-sessions/{sid}:extend", {**BY, "minutes": 5, "reason": "r"}, "examiner"),
        ("POST", f"/exam-sessions/{sid}:sign-off", BY, "examiner"),
        ("GET", f"/exam-sessions/{sid}/audit", None, "examiner"),
        ("GET", f"/exam-sessions/{sid}/bundle", None, "examiner"),
        ("POST", f"/exam-sessions/{sid}:submit", {"step": "request"}, "candidate"),
        ("POST", f"/exam-sessions/{sid}/integrity", {"kind": "focus_lost"}, "candidate"),
        ("GET", f"/documents/{d}", None, "both"),
        ("GET", f"/documents/{d}/audit", None, "both"),
        ("POST", f"/documents/{d}/utterances", {"text": "x", "client_seq": 9}, "candidate"),
        ("POST", f"/documents/{d}/ops", {"base_seq": 0, "ops": [insert()]}, "candidate"),
        ("POST", f"/documents/{d}/undo", {"base_seq": 0, "count": 1}, "candidate"),
        ("POST", f"/documents/{d}/verify", {"check": "equivalent"}, "nobody"),
    ]


def test_the_list_above_covers_every_exam_route():
    from app.main import app
    paths = app.openapi()["paths"]
    s = {"id": "{sid}", "questions": [{"document_id": "{did}"}]}
    listed = {(m, "/v1" + p.replace("/q1", "/{qid}")) for m, p, _, _ in calls(s)}
    all_ = {(m.upper(), p) for p, ms in paths.items() for m in ms}
    open_ = {("GET", "/v1/health"), ("GET", "/v1/keys"), ("POST", "/v1/exports"), ("POST", "/v1/documents"), ("POST", "/v1/exam-sessions"), ("POST", "/v1/exam-sessions/{sid}/tokens"),
             # take no exam credential at all: a call that carries one is refused (test_parse.py)
             ("GET", "/v1/parse"), ("POST", "/v1/parse"),
             # accounts, the same (test_api_v1_auth.py)
             ("GET", "/api/v1/ready"), ("GET", "/api/v1/me"), ("PATCH", "/api/v1/me"), ("GET", "/api/v1/me/preferences"),
             ("PATCH", "/api/v1/me/preferences"), ("POST", "/api/v1/auth/dev/sign-in"),
             # documents, the same (test_api_v1_auth.py, test_api_v1_documents.py): practice work of an account, never a sitting's
             *((m, f"/api/v1/documents{p}") for m, p in (
                 ("GET", ""), ("POST", ""), ("GET", "/{doc}"), ("PATCH", "/{doc}"), ("DELETE", "/{doc}"), ("POST", "/{doc}/duplicate"), ("POST", "/{doc}/bin"),
                 ("POST", "/{doc}/restore"), ("POST", "/{doc}/words"), ("POST", "/{doc}/objects"), ("POST", "/{doc}/objects/order"), ("PATCH", "/{doc}/objects/{obj}"),
                 ("DELETE", "/{doc}/objects/{obj}"), ("POST", "/{doc}/undo"), ("POST", "/{doc}/redo"), ("GET", "/{doc}/versions"), ("GET", "/{doc}/versions/{number}"),
                 ("POST", "/{doc}/versions/{number}/restore"))),
             # the compiler, the same (test_api_v1_auth.py, test_api_v1_compiler.py)
             ("GET", "/api/v1/compiler"), *(("GET", f"/api/v1/documents/{{doc}}/{p}") for p in ("compilation", "transformations", "objects/{obj}/speech", "objects/{obj}/provenance")),
             *(("POST", f"/api/v1/documents/{{doc}}/{p}") for p in ("compile", "validate", "lock", "polish", "objects/{obj}/edit", "objects/{obj}/answer", "objects/{obj}/ai",
                                                                   "transformations/{tid}/decision")),
             # exports, oral defence, the knowledge graph, own data and closing, the same (test_api_v1_auth.py, test_api_v1_practice.py)
             ("POST", "/api/v1/documents/{doc}/export"), ("POST", "/api/v1/documents/{doc}/defence"), ("GET", "/api/v1/documents/{doc}/defence"), ("GET", "/api/v1/defence"),
             ("GET", "/api/v1/defence/{session}"), ("DELETE", "/api/v1/defence/{session}"), ("POST", "/api/v1/defence/{session}/answers"), ("GET", "/api/v1/me/data"), ("POST", "/api/v1/me/close"),
             *((m, f"/api/v1/me/knowledge{p}") for m, p in (
                 ("GET", ""), ("DELETE", ""), ("GET", "/consent"), ("POST", "/consent"), ("GET", "/export"), ("POST", "/nodes"), ("PATCH", "/nodes/{node}"), ("DELETE", "/nodes/{node}"),
                 ("POST", "/nodes/{node}/merge"), ("POST", "/edges"), ("DELETE", "/edges/{edge}"), ("POST", "/evidence"), ("DELETE", "/evidence/{evidence}"))),
             # exams of accounts (test_api_v1_exams.py): nothing of /v1's credentials opens them, and a token of theirs opens nothing here
             *((m, f"/api/v1/exams{p}") for m, p in (
                 ("GET", ""), ("POST", ""), ("GET", "/key"), ("POST", "/join"), ("GET", "/{exam}"), ("PATCH", "/{exam}/paper"), ("POST", "/{exam}/questions"),
                 ("PATCH", "/{exam}/questions/{question}"), ("GET", "/{exam}/questions/{question}"),
                 *(("POST", f"/{{exam}}/questions/{{question}}/{x}") for x in ("remove", "approve", "words")),
                 *(("POST", f"/{{exam}}/{x}") for x in ("invite", "start", "pause", "resume", "extend", "close", "sign-off", "ready", "connect", "submit", "integrity")),
                 *(("GET", f"/{{exam}}/{x}") for x in ("log", "record", "script"))))}
    assert all_ - listed == open_


def bad_tokens(kit, s, good):
    c = claims_of(good)
    other = Signer(b"z" * 32)
    head, body, sig = good.split(".")
    flipped = bytearray(unb64url(sig))
    flipped[0] ^= 1
    now = kit.clock.w
    tampered = canonical({**c, "role": "examiner", "exp": c["exp"] + 1}).encode()
    return {
        "missing": None, "empty": "", "garbage": "x", "two parts": f"{head}.{body}", "four parts": good + ".x", "v2": f"v2.{body}.{sig}", "v0 none": f"v1.{body}.",
        "wrong key": forge(other, c), "wrong key, right kid": forge(other, {**c, "kid": kit.signer.kid}),
        "right key, wrong kid": forge(kit.signer, {**c, "kid": other.kid}),
        "flipped signature": f"{head}.{body}.{b64url(bytes(flipped))}", "tampered payload": f"{head}.{b64url(tampered)}.{sig}",
        "signed for another purpose": forge(kit.signer, c, AUDIT), "padded": f"{head}.{body}.{sig}==", "whitespace": f" {head}.{body}. {sig}",
        "not canonical base64": f"{head}.{body}.{sig[:-1]}{'B' if sig[-1] != 'B' else 'C'}",
        "expired": forge(kit.signer, {**c, "exp": now}), "from the future": forge(kit.signer, {**c, "iat": now + 10 ** 7, "exp": now + 10 ** 8}),
        "other session": forge(kit.signer, {**c, "sid": "s_other"}), "other mode": forge(kit.signer, {**c, "mode": "practice"}),
        "other exam mode": forge(kit.signer, {**c, "mode": "assessment"}),
        "extra capability": forge(kit.signer, {**c, "caps": [*c["caps"], "consistency_feedback"]}), "no capabilities": forge(kit.signer, {**c, "caps": []}),
        "unknown jti": forge(kit.signer, {**c, "jti": "0" * 32}), "role not the issued one": forge(kit.signer, {**c, "role": "examiner" if c["role"] == "candidate" else "candidate"}),
        "unknown role": forge(kit.signer, {**c, "role": "admin"}), "extra claim": forge(kit.signer, {**c, "admin": True}),
        "missing claim": forge(kit.signer, {k: v for k, v in c.items() if k != "exp"}), "exp text": forge(kit.signer, {**c, "exp": "9999999999999"}),
        "exp bool": forge(kit.signer, {**c, "exp": True}), "exp null": forge(kit.signer, {**c, "exp": None}), "v bool": forge(kit.signer, {**c, "v": True}),
        "not an object": forge(kit.signer, None, raw=b"[]"), "not json": forge(kit.signer, None, raw=b"{"), "not utf-8": forge(kit.signer, None, raw=b"\xff"),
        "duplicate key": forge(kit.signer, None, raw=canonical(c).encode()[:-1] + b',"role":"examiner"}'), "huge": "v1." + "A" * 8000 + "." + sig,
    }


def test_every_exam_call_refuses_every_bad_token(kit):
    s, ex, cand = kit.live()
    before = kit.get(f"/exam-sessions/{s['id']}", token=ex).json()
    n = 0
    for method, path, body, who in calls(s):
        good = ex if who == "examiner" else cand
        for name, bad in bad_tokens(kit, s, good).items():
            r = kit.req(method, path, body, token=bad, idem="k")
            refused(r, 403, "policy_forbidden")
            assert good[:40] not in r.text and SECRET not in r.text, name
            n += 1
    assert n > 700
    after = kit.get(f"/exam-sessions/{s['id']}", token=ex).json()
    assert after == before  # nothing happened, nothing was logged


def test_two_tokens_at_once_are_refused(kit):
    s, ex, cand = kit.live()
    h = [("X-Scribe-Policy", cand), ("X-Scribe-Policy", ex)]
    r = kit.http.get(f"/v1/exam-sessions/{s['id']}", headers=h)
    refused(r, 403, "policy_forbidden", "token_missing")


def test_a_token_works_only_in_its_own_session(kit):
    a, ex_a, cand_a = kit.live()
    b, ex_b, cand_b = kit.live()
    for method, path, body, who in calls(b):
        for t in (ex_a, cand_a):
            refused(kit.req(method, path, body, token=t, idem="k"), 403, "policy_forbidden", "token_wrong_session")


def test_roles_are_separate(kit):
    s, ex, cand = kit.live()
    for method, path, body, who in calls(s):
        if who == "examiner":
            refused(kit.req(method, path, body, token=cand, idem="k"), 403, "policy_forbidden", "wrong_role")
        if who == "candidate":
            refused(kit.req(method, path, body, token=ex, idem="k"), 403, "policy_forbidden", "wrong_role")


def test_the_secret_alone_is_not_a_token_and_a_token_is_not_the_secret(kit):
    s, ex, cand = kit.live()
    for method, path, body, who in calls(s):
        refused(kit.req(method, path, body, secret=SECRET, idem="k"), 403, "policy_forbidden", "token_missing")
    for t in (ex, cand):
        refused(kit.post(f"/exam-sessions/{s['id']}/tokens", {"role": "examiner"}, token=t), 403, "policy_forbidden", "examiner_refused")
        refused(kit.post("/exam-sessions", {"title": "T", "mode": "scribe", "baseMinutes": 5, "questions": []}, token=t), 403, "policy_forbidden", "examiner_refused")


@pytest.mark.parametrize("given", [None, "", "wrong", SECRET + " x", SECRET.upper(), "é"])
def test_wrong_examiner_secret(kit, given):
    s = kit.session()
    h = {} if given is None else {"X-Scribe-Examiner": given.encode()}
    r = kit.http.post(f"/v1/exam-sessions/{s['id']}/tokens", json={"role": "candidate"}, headers=h)
    refused(r, 403, "policy_forbidden", "examiner_refused")


@pytest.mark.parametrize("secret", [None, "", "short"])
def test_no_examiner_secret_configured_fails_closed(tmp_path, secret):
    kit = Kit(tmp_path, secret=secret)
    for given in (None, secret or "", SECRET):
        h = {} if given is None else {"X-Scribe-Examiner": given}
        r = kit.http.post("/v1/exam-sessions", json={"title": "T", "mode": "scribe", "baseMinutes": 5, "questions": []}, headers=h)
        refused(r, 403, "policy_forbidden", "examiner_not_configured")


def test_no_signing_key_fails_closed(tmp_path):
    kit = Kit(tmp_path, seed=None)
    r = kit.post("/exam-sessions", {"title": "T", "mode": "scribe", "baseMinutes": 5, "questions": []}, secret=SECRET)
    refused(r, 403, "policy_forbidden", "no_signing_key")
    refused(kit.get("/keys"), 403, "policy_forbidden", "no_signing_key")
    assert kit.get("/health").status_code == 200
    assert kit.practice()  # practice does not need it


def test_expiry_and_replacement(kit):
    s, ex, cand = kit.live()
    newer = kit.candidate(s["id"])
    refused(kit.get(f"/exam-sessions/{s['id']}", token=cand), 403, "policy_forbidden", "token_revoked")
    assert kit.get(f"/exam-sessions/{s['id']}", token=newer).status_code == 200
    kit.clock.forward(12 * 3600_000)
    refused(kit.get(f"/exam-sessions/{s['id']}", token=newer), 403, "policy_forbidden", "token_expired")
    refused(kit.get(f"/exam-sessions/{s['id']}", token=ex), 403, "policy_forbidden", "token_expired")
    assert kit.candidate(s["id"])  # the examiner's secret can always issue a fresh one


def test_tokens_die_at_submission_and_sign_off(kit):
    s, ex, cand = kit.live()
    sid = s["id"]
    kit.submit(sid, cand)
    for method, path, body, who in calls(s):
        if who in ("candidate", "both"):
            refused(kit.req(method, path, body, token=cand, idem="k"), 423, "session_closed")
    refused(kit.post(f"/exam-sessions/{sid}/tokens", {"role": "candidate"}, secret=SECRET), 423, "session_closed")
    assert kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex).json()["ok"]
    for method, path, body, who in calls(s):
        if who in ("candidate", "both"):
            refused(kit.req(method, path, body, token=cand, idem="k"), 423, "session_closed")


def test_a_policy_change_before_the_start_voids_the_candidate_token(kit):
    s = kit.session()
    cand = kit.candidate(s["id"])
    assert kit.req("PATCH", f"/exam-sessions/{s['id']}/paper", {**BY, "compensatoryMinutes": 99}, token=s["examiner_token"]).status_code == 200
    refused(kit.get(f"/exam-sessions/{s['id']}", token=cand), 403, "policy_forbidden", "token_stale_policy")


def test_claims_are_the_server_state(kit):
    s, _, cand = kit.live(mode="assessment")
    c = claims_of(cand)
    assert (c["sid"], c["mode"], c["role"], c["cand"], c["comp"]) == (s["id"], "assessment", "candidate", "cand-7", 20)
    assert "consistency_feedback" not in c["caps"] and "auto_submit" not in c["caps"]


def test_public_key_verifies_a_token(kit):
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    s, _, cand = kit.live()
    k = kit.get("/keys").json()
    assert k["alg"] == "Ed25519" and k["kid"] == claims_of(cand)["kid"]
    _, payload, sig = cand.split(".")
    Ed25519PublicKey.from_public_bytes(unb64url(k["public_key"])).verify(unb64url(sig), POLICY + unb64url(payload))
    assert "private" not in json.dumps(k)


# --- the key itself -----------------------------------------------------------------------------------

def test_dev_key_is_made_once_with_a_warning_and_never_logged(tmp_path, caplog):
    path = tmp_path / "sub" / "signing_key"
    with caplog.at_level(logging.DEBUG):
        a = load_signer(None, path)
    assert "DEVELOPMENT" in caplog.text and str(path) in caplog.text
    secret = path.read_text()
    assert secret not in caplog.text and secret not in repr(a) and len(base64.b64decode(secret)) == 32
    if os.name != "nt":
        assert path.stat().st_mode & 0o077 == 0
    caplog.clear()
    assert load_signer("", path).kid == a.kid and caplog.text == ""


@pytest.mark.parametrize("text", ["", "x", base64.b64encode(b"k" * 31).decode(), base64.b64encode(b"k" * 33).decode(), "é", "k" * 32])
def test_a_bad_key_is_never_replaced_or_quoted(tmp_path, text):
    path = tmp_path / "key"
    path.write_text(text, encoding="utf-8")
    with pytest.raises(KeyError_) as e:
        load_signer(None, path)
    assert path.read_text(encoding="utf-8") == text
    if text:
        assert text not in str(e.value).replace(str(path), "")
        with pytest.raises(KeyError_):
            load_signer(text, tmp_path / "other")
        assert not (tmp_path / "other").exists()


def test_env_key_wins_and_signatures_are_domain_separated(tmp_path):
    s = load_signer(base64.b64encode(b"a" * 32).decode(), tmp_path / "nope")
    assert s.kid == Signer(b"a" * 32).kid and not (tmp_path / "nope").exists()
    sig = s.sign(POLICY, b"m")
    assert s.verify(POLICY, b"m", sig) and not s.verify(AUDIT, b"m", sig) and not s.verify(POLICY, b"m", b"") and not s.verify(POLICY, b"M", sig)


def test_the_default_key_and_database_are_git_ignored():
    import subprocess
    root = Path(__file__).resolve().parents[2]
    for p in ("backend/.scribe/signing_key", "backend/.scribe/scribe.db", "backend/.scribe/scribe.db-wal"):
        r = subprocess.run(["git", "check-ignore", "-q", p], cwd=root)
        assert r.returncode == 0, p


@pytest.mark.parametrize("bad", ["a b", "a=", "a+b/", "é", "A", "QQB"])
def test_base64url_is_strict(bad):
    with pytest.raises(ValueError):
        unb64url(bad)
