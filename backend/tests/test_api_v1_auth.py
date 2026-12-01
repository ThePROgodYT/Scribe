"""Settings, token verification, JWKS and the development sign-in. No database needed."""
from __future__ import annotations

import json
import logging
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from uuid import UUID

import pytest
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient

from app.api_v1.devauth import DevSignIn
from app.api_v1.jwks import Jwks, JwksUnavailable, fetch
from app.api_v1.routes import Api
from app.api_v1.settings import Settings, SettingsError
from app.api_v1.tokens import TokenError, Verifier
from app.main import app
from tests.tokens_kit import (EC_384, EC_KEY, EC_OTHER, ISSUER, JWKS, RSA_KEY, RSA_SMALL, SECRET, USER, b64, claims, ec_jwk, es, hs, raw,
                              rs, rsa_jwk, settings, sign_es, sign_hs, sign_rs)

PG = "postgresql://scribe_app:pw@127.0.0.1:5/scribe"


def jwks(keys: dict = JWKS, **kw) -> Jwks:
    return Jwks("https://project.example/jwks", fetch=lambda _: json.dumps(keys).encode(), **kw)


SYM = Verifier(ISSUER, secret=SECRET.encode())
ASYM = Verifier(ISSUER, jwks=jwks())
BOTH = Verifier(ISSUER, secret=SECRET.encode(), jwks=jwks())


def refused(v: Verifier, token: str) -> str:
    with pytest.raises(TokenError) as e:
        v.verify(token)
    assert token not in str(e.value) or not token
    return e.value.reason


# --- good tokens ------------------------------------------------------------------------------------

@pytest.mark.parametrize("v,make", [(SYM, hs), (ASYM, es), (ASYM, rs), (BOTH, hs), (BOTH, es), (BOTH, rs)])
def test_good_tokens(v, make):
    who = v.verify(make())
    assert who.user_id == UUID(USER) and who.email == "ann@example.org"
    assert v.verify(make(email=...)).email is None
    assert v.verify(make(aud=["other", "authenticated"])).user_id == UUID(USER)


# --- signature, algorithm and key -------------------------------------------------------------------

def pem() -> bytes:
    return RSA_KEY.public_key().public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)


def jwk_bytes(kid: str) -> bytes:
    return json.dumps(next(k for k in JWKS["keys"] if k["kid"] == kid)).encode()


def nothing(_: bytes) -> bytes:
    return b""


@pytest.mark.parametrize("v", [SYM, ASYM, BOTH], ids=["hs", "jwks", "both"])
@pytest.mark.parametrize("token", [
    *[raw({"alg": a, "typ": "JWT", **k}, claims(), nothing) for a in ("none", "None", "NONE", "nOnE", "") for k in ({}, {"kid": "ec1"})],
    raw({"typ": "JWT"}, claims(), nothing), raw({"alg": None}, claims(), nothing), raw({"alg": ["HS256"]}, claims()), raw({"alg": 1}, claims()),
    raw({"alg": "HS256"}, claims(), nothing),
    raw({"alg": "HS256"}, claims(), lambda m: sign_hs(m, "another-secret-of-32-bytes-or-more")),
    raw({"alg": "HS256"}, claims(), lambda m: sign_hs(m, b"")),
    raw({"alg": "HS256", "kid": "rsa1"}, claims(), lambda m: sign_hs(m, pem())),  # key confusion: a public key used as a secret
    raw({"alg": "HS256", "kid": "rsa1"}, claims(), lambda m: sign_hs(m, pem().strip())),
    raw({"alg": "HS256", "kid": "ec1"}, claims(), lambda m: sign_hs(m, jwk_bytes("ec1"))),
    raw({"alg": "HS256", "kid": "rsa1"}, claims(), lambda m: sign_hs(m, jwk_bytes("rsa1"))),
    raw({"alg": "HS384"}, claims(), lambda m: sign_hs(m, h="sha384")), raw({"alg": "HS512"}, claims(), lambda m: sign_hs(m, h="sha512")),
    raw({"alg": "ES256", "kid": "ec1"}, claims(), lambda m: sign_es(m, EC_OTHER)), raw({"alg": "ES256", "kid": "ec1"}, claims(), lambda m: b"\0" * 64),
    raw({"alg": "ES256", "kid": "ec1"}, claims(), nothing), raw({"alg": "ES256", "kid": "rsa1"}, claims(), sign_es),
    raw({"alg": "RS256", "kid": "ec1"}, claims(), sign_rs), raw({"alg": "PS256", "kid": "rsa1"}, claims(), sign_rs),
    raw({"alg": "ES384", "kid": "ec1"}, claims(), lambda m: sign_es(m, EC_384)), raw({"alg": "EdDSA", "kid": "ec1"}, claims(), sign_es),
    raw({"alg": "ES256"}, claims(), sign_es), raw({"alg": "ES256", "kid": "nope"}, claims(), sign_es), raw({"alg": "ES256", "kid": 1}, claims(), sign_es),
    raw({"alg": "ES256", "kid": ""}, claims(), sign_es), raw({"alg": "ES256", "kid": "../../x"}, claims(), sign_es),
    raw({"alg": "ES256", "jwk": ec_jwk(EC_OTHER, "x")}, claims(), lambda m: sign_es(m, EC_OTHER)),  # the token's own key
    raw({"alg": "ES256", "kid": "ec1", "jwk": ec_jwk(EC_OTHER, "ec1")}, claims(), lambda m: sign_es(m, EC_OTHER)),
    raw({"alg": "ES256", "kid": "x", "jku": "https://evil.example/jwks"}, claims(), lambda m: sign_es(m, EC_OTHER)),
    raw({"alg": "HS256", "crit": ["b64"], "b64": False}, claims()), raw({"alg": "HS256", "crit": ["x"], "x": 1}, claims()),
    raw('{"alg":"none","alg":"HS256"}', claims()), raw('{"alg":"HS256","alg":"none"}', claims()),
    raw("[]", claims()), raw("1", claims()), raw("{", claims()),
], ids=lambda t: "")
def test_forged_tokens(v, token):
    assert refused(v, token) == "invalid"


def test_an_algorithm_needs_its_own_key():
    assert refused(SYM, es()) == refused(SYM, rs()) == refused(ASYM, hs()) == "invalid"


def test_tampering():
    for make in (hs, es, rs):
        h, p, s = make().split(".")
        other = b64(json.dumps(claims(sub="b0000000-0000-4000-8000-00000000000b")).encode())
        for t in (f"{h}.{other}.{s}", f"{h}.{p}.{s[:-4]}AAAA", f"{h}.{p}.", f"{h}.{p}", f"{h}..{s}", f".{p}.{s}", f"{h}.{p}.{s}.{s}", f"{h}.{p}.{s} ", f" {h}.{p}.{s}",
                  f"{h}.{p}.{s}=", f"{h}\n.{p}.{s}", "", ".", "..", "a.b.c", "x" * 9000, "é.é.é", "\ud800.a.b", "e30.e30.e30"):
            assert refused(BOTH, t) == "invalid"


# --- claims --------------------------------------------------------------------------------------------

NOW = int(time.time())


@pytest.mark.parametrize("bad", [
    {"exp": ...}, {"exp": None}, {"exp": str(NOW + 999)}, {"exp": True}, {"exp": NOW + 0.5}, {"exp": [NOW + 99]}, {"exp": 10**30},
    {"iat": ...}, {"iat": NOW + 3600}, {"iat": "now"}, {"nbf": NOW + 3600}, {"nbf": "x"}, {"nbf": None},
    {"aud": ...}, {"aud": "anon"}, {"aud": ""}, {"aud": []}, {"aud": ["other"]}, {"aud": None}, {"aud": {"authenticated": 1}}, {"aud": ["authenticated", 1]},
    {"aud": "Authenticated"}, {"aud": "authenticated "}, {"iss": ...}, {"iss": "https://evil.example/auth/v1"}, {"iss": ISSUER + "/"}, {"iss": ISSUER.upper()},
    {"iss": [ISSUER]}, {"iss": None}, {"sub": ...}, {"sub": None}, {"sub": ""}, {"sub": "user"}, {"sub": USER.upper()}, {"sub": "{%s}" % USER},
    {"sub": USER.replace("-", "")}, {"sub": USER + "' or true --"}, {"sub": f"{USER} "}, {"sub": f"{USER}\n"}, {"sub": "urn:uuid:" + USER}, {"sub": 1}, {"sub": [USER]},
    {"sub": "00000000-0000-0000-0000-000000000000"}, {"role": ...}, {"role": "anon"}, {"role": "service_role"}, {"role": "supabase_admin"}, {"role": ""},
    {"role": ["authenticated"]}, {"role": None}, {"is_anonymous": True}, {"is_anonymous": "true"},
])
def test_bad_claims(bad):
    for v, make in ((SYM, hs), (ASYM, es)):
        assert refused(v, make(**bad)) == "invalid"


def test_expired():
    NOW = int(time.time())  # not the time of collection: in the whole suite that is minutes ago
    assert refused(SYM, hs(exp=NOW - 60)) == refused(ASYM, es(exp=NOW - 60)) == "expired"
    assert refused(SYM, hs(exp=0)) == refused(SYM, hs(exp=-1)) == "expired"
    assert refused(SYM, raw({"alg": "HS256"}, claims(exp=NOW - 60), lambda m: sign_hs(m, "x" * 40))) == "invalid"  # says nothing about a forged one
    assert SYM.verify(hs(exp=NOW + 30, iat=NOW - 10)).user_id
    late = Verifier(ISSUER, secret=SECRET.encode(), clock=lambda: NOW + 7200.0)
    assert refused(late, hs()) == "expired"


@pytest.mark.parametrize("payload", ["[]", "null", "1", "{", '{"exp":NaN}', json.dumps(claims())[:-1] + ',"exp":Infinity}', json.dumps(claims())[:-1] + ',"sub":"x"}',
                                     json.dumps(claims())[:-1] + ',"role":"service_role"}', "[" * 5000, json.dumps(claims(x="\ud800"))[:-1] + ',"exp":1e999}'])
def test_odd_payloads(payload):
    assert refused(SYM, raw({"alg": "HS256"}, payload)) == "invalid"


def test_odd_emails_are_dropped_not_trusted():
    for bad in (1, ["a@b"], "x" * 400, "a\x00@b", "a\n@b", ""):
        assert SYM.verify(hs(email=bad)).email is None


# --- JWKS ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("keys", [
    [{"kty": "oct", "kid": "ec1", "k": b64(SECRET.encode()), "alg": "ES256"}], [ec_jwk(EC_KEY, "ec1", use="enc")], [ec_jwk(EC_KEY, "ec1", alg="RS256")],
    [ec_jwk(EC_KEY, "ec1", crv="P-384")], [ec_jwk(EC_384, "ec1", crv="P-384")], [ec_jwk(EC_KEY, "ec1", key_ops=["sign"])], [ec_jwk(EC_KEY, "ec1", x="AA")],
    [ec_jwk(EC_KEY, "ec1"), ec_jwk(EC_OTHER, "ec1")], [], [None, 1, "x"], [{"kty": "EC"}],
])
def test_jwks_keys_that_must_not_be_used(keys):
    assert refused(Verifier(ISSUER, jwks=jwks({"keys": keys})), es()) == "invalid"


def test_small_rsa_keys_are_refused():
    v = Verifier(ISSUER, jwks=jwks({"keys": [rsa_jwk(RSA_SMALL, "rsa1")]}))
    assert refused(v, raw({"alg": "RS256", "kid": "rsa1"}, claims(), lambda m: sign_rs(m, RSA_SMALL))) == "invalid"


def test_an_oct_key_in_the_jwks_is_never_an_hmac_secret():
    v = Verifier(ISSUER, jwks=jwks({"keys": [{"kty": "oct", "kid": "k", "k": b64(SECRET.encode()), "alg": "HS256"}]}))
    assert refused(v, raw({"alg": "HS256", "kid": "k"}, claims())) == "invalid"


def test_jwks_is_cached_rotates_and_is_not_hammered():
    calls, now, body = [], [1000.0], [{"keys": [ec_jwk(EC_KEY, "ec1")]}]

    def get(_):
        calls.append(1)
        if body[0] is None:
            raise JwksUnavailable("down")
        return json.dumps(body[0]).encode()

    j = Jwks("https://x.example", fetch=get, clock=lambda: now[0])
    v = Verifier(ISSUER, jwks=j)
    for _ in range(5):
        v.verify(es())
    assert len(calls) == 1
    for i in range(20):  # unknown key ids cannot make us fetch over and over
        refused(v, es(kid=f"random{i}"))
    assert len(calls) == 1
    body[0] = {"keys": [ec_jwk(EC_KEY, "ec2")]}
    now[0] += 31
    assert v.verify(es(kid="ec2"))
    assert len(calls) == 2
    assert refused(v, es(kid="ec1")) == "invalid"  # the retired key is gone
    body[0] = None
    now[0] += 120
    assert v.verify(es(kid="ec2"))  # still cached
    now[0] += 3600
    with pytest.raises(JwksUnavailable):  # too old, and the server is down: refuse, do not guess
        v.verify(es(kid="ec2"))
    with pytest.raises(JwksUnavailable):
        v.verify(es(kid="ec2"))


@pytest.mark.parametrize("body", [b"", b"not json", b"[]", b'{"keys":1}', b"\xff", b"[" * 5000])
def test_bad_jwks_documents(body):
    with pytest.raises(JwksUnavailable):
        Verifier(ISSUER, jwks=Jwks("https://x.example", fetch=lambda _: body)).verify(es())


@pytest.fixture
def web():
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/jwks":
                out, code = json.dumps(JWKS).encode(), 200
            elif self.path == "/big":
                out, code = b"x" * 300_000, 200
            elif self.path == "/redirect":
                out, code = b"", 302
            else:
                out, code = b"", 500
            self.send_response(code)
            if code == 302:
                self.send_header("Location", "/jwks")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

        def log_message(self, *_):
            pass

    s = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_port}"
    s.shutdown()
    s.server_close()


def test_jwks_over_real_http(web):
    assert Verifier(ISSUER, jwks=Jwks(web + "/jwks")).verify(es()).user_id == UUID(USER)
    for path in ("/redirect", "/big", "/error"):
        with pytest.raises(JwksUnavailable):
            fetch(web + path)
    with pytest.raises(JwksUnavailable):
        fetch("http://127.0.0.1:1/jwks")


def test_the_shape_of_the_key_that_supabase_published():
    """One ES256 key with these fields, as the owner's project had on 2026-11-30. The key here is made up."""
    kid = "0f8e6f7c-1111-4222-8333-444444444444"
    key = ec_jwk(EC_KEY, kid)
    assert set(key) == {"alg", "crv", "ext", "key_ops", "kid", "kty", "use", "x", "y"}
    assert (key["alg"], key["crv"], key["kty"], key["use"], key["ext"], key["key_ops"]) == ("ES256", "P-256", "EC", "sig", True, ["verify"])
    asked = []

    def fetch(url):
        asked.append(url)
        return json.dumps({"keys": [key]}).encode()
    s = load(SUPABASE_URL="https://project.example")
    v = Verifier(s.jwt_issuer, s.jwt_audience, s.jwt_secret, Jwks(s.jwks_url, fetch=fetch))
    assert v.verify(es(kid=kid)).user_id == UUID(USER)
    assert asked == ["https://project.example/auth/v1/.well-known/jwks.json"]
    head = {"alg": "ES256", "typ": "JWT", "kid": kid}
    for bad in (raw(head, claims(), lambda m: sign_es(m, EC_OTHER)), es(kid="another"), hs(), raw({**head, "alg": "HS256"}, claims()),
                raw({**head, "alg": "none"}, claims(), lambda _: b"")):
        with pytest.raises(TokenError):
            v.verify(bad)
    for wrong in ({"key_ops": ["sign"]}, {"key_ops": []}, {"use": "enc"}, {"crv": "P-384"}, {"alg": "RS256"}):
        with pytest.raises(TokenError):
            Verifier(s.jwt_issuer, jwks=Jwks("https://x.example", fetch=lambda _: json.dumps({"keys": [{**key, **wrong}]}).encode())).verify(es(kid=kid))


# --- settings ------------------------------------------------------------------------------------------

def load(**env) -> Settings:
    return Settings.load(env, None)


def test_settings_defaults_are_off():
    s = load()
    assert s.database_url is None and s.production and not s.dev_auth and s.jwt_secret is None and s.jwks_url is None
    s = load(SUPABASE_URL="https://abc.supabase.co/")
    assert s.jwt_issuer == "https://abc.supabase.co/auth/v1" and s.jwks_url == "https://abc.supabase.co/auth/v1/.well-known/jwks.json"
    assert s.jwt_audience == "authenticated"


@pytest.mark.parametrize("env,name", [
    ({"SCRIBE_ENV": "prod"}, "SCRIBE_ENV"), ({"SCRIBE_DEV_AUTH": "yes"}, "SCRIBE_DEV_AUTH"),
    ({"SCRIBE_DEV_AUTH": "1"}, "SCRIBE_DEV_AUTH"),  # SCRIBE_ENV not set means production
    ({"SCRIBE_DEV_AUTH": "1", "SCRIBE_ENV": "production"}, "SCRIBE_DEV_AUTH"),
    ({"SCRIBE_DEV_AUTH": "1", "SCRIBE_ENV": "development", "SUPABASE_URL": "https://abc.supabase.co"}, "SCRIBE_DEV_AUTH"),
    ({"SCRIBE_DEV_AUTH": "1", "SCRIBE_ENV": "development", "SCRIBE_JWT_SECRET": SECRET, "SCRIBE_JWT_ISSUER": ISSUER}, "SCRIBE_DEV_AUTH"),
    ({"SCRIBE_DEV_AUTH": "1", "SCRIBE_ENV": "development", "SCRIBE_DATABASE_URL": "postgresql://scribe_app:hunter2@db.example/x?sslmode=verify-full"}, "SCRIBE_DEV_AUTH"),
    ({"SCRIBE_JWT_SECRET": "short", "SCRIBE_JWT_ISSUER": ISSUER}, "SCRIBE_JWT_SECRET"), ({"SCRIBE_JWT_SECRET": SECRET}, "SCRIBE_JWT_ISSUER"),
    ({"SUPABASE_URL": "http://abc.supabase.co"}, "SUPABASE_URL"), ({"SCRIBE_JWKS_URL": "http://x.example", "SCRIBE_JWT_ISSUER": ISSUER}, "SCRIBE_JWKS_URL"),
    ({"SCRIBE_JWKS_URL": "file:///etc/passwd", "SCRIBE_JWT_ISSUER": ISSUER}, "SCRIBE_JWKS_URL"),
    ({"SCRIBE_DATABASE_URL": "sqlite:///hunter2.db"}, "SCRIBE_DATABASE_URL"), ({"SCRIBE_DATABASE_URL": "hunter2"}, "SCRIBE_DATABASE_URL"),
    ({"SCRIBE_DATABASE_URL": "postgresql://scribe_app:hunter2@db.example/x"}, "SCRIBE_DATABASE_URL"),  # no TLS to another machine
    *[({"SCRIBE_DATABASE_URL": f"postgresql://scribe_app:hunter2@db.example/x?sslmode={m}"}, "SCRIBE_DATABASE_URL")
      for m in ("disable", "allow", "prefer", "require", "VERIFY-FULL", "", "verify-full&sslmode=require", "require&sslmode=verify-full")],  # the server is not verified
    ({"SCRIBE_MIGRATION_DATABASE_URL": "postgresql://scribe_owner:hunter2@db.example/x?sslmode=require"}, "SCRIBE_MIGRATION_DATABASE_URL"),
    ({"SCRIBE_DATABASE_URL": "postgresql://scribe_app:hunter2@127.0.0.1,db.example/x"}, "SCRIBE_DATABASE_URL"),
    ({"SCRIBE_DATABASE_URL": "postgresql://scribe_app:hunter2@127.0.0.1/x?host=db.example"}, "SCRIBE_DATABASE_URL"),
    ({"SCRIBE_DATABASE_URL": "postgresql://scribe_owner:hunter2@127.0.0.1/x", "SCRIBE_MIGRATION_DATABASE_URL": "postgresql://scribe_owner:hunter2@127.0.0.1/x"},
     "SCRIBE_MIGRATION_DATABASE_URL"),
    ({"SCRIBE_API_CORS_ORIGINS": "http://["}, "SCRIBE_API_CORS_ORIGINS"), ({"SCRIBE_API_CORS_ORIGINS": "*"}, "SCRIBE_API_CORS_ORIGINS"), ({"SCRIBE_API_CORS_ORIGINS": "http://localhost:3000/x"}, "SCRIBE_API_CORS_ORIGINS"),
])
def test_bad_settings_are_refused_without_quoting_them(env, name):
    with pytest.raises(SettingsError) as e:
        load(**env)
    assert name in str(e.value) and "hunter2" not in str(e.value) and SECRET not in str(e.value)


def test_good_settings():
    s = load(SCRIBE_DATABASE_URL=PG, SCRIBE_ENV="development", SCRIBE_DEV_AUTH="1")
    assert s.dev_auth and not s.production
    for mode in ("verify-full", "verify-ca"):
        assert load(SCRIBE_DATABASE_URL=f"postgres://scribe_app:pw@db.example/x?sslmode={mode}").database_url
        assert load(SCRIBE_MIGRATION_DATABASE_URL=f"postgresql://scribe_owner:pw@db.example/x?sslmode={mode}").migration_url
    assert load(SCRIBE_API_CORS_ORIGINS="https://a.example, http://localhost:3000").cors_origins == ["https://a.example", "http://localhost:3000"]


def test_settings_do_not_print_secrets():
    s = load(SCRIBE_DATABASE_URL=PG.replace("pw", "hunter2"), SCRIBE_JWT_SECRET=SECRET, SCRIBE_JWT_ISSUER=ISSUER)
    assert "hunter2" not in repr(s) and SECRET not in repr(s) and "hunter2" not in str(s)
    assert SECRET not in repr(SYM) and "hunter2" not in repr(vars(s).keys())


def test_env_file_is_read_and_the_environment_wins(tmp_path):
    f = tmp_path / ".env"
    f.write_text("SCRIBE_ENV=development\nSCRIBE_JWT_AUDIENCE=fromfile\nOTHER=x\n", encoding="utf-8")
    assert Settings.load({}, f).jwt_audience == "fromfile" and not Settings.load({}, f).production
    assert Settings.load({"SCRIBE_JWT_AUDIENCE": "real"}, f).jwt_audience == "real"
    assert Settings.load({}, tmp_path / "none").production
    assert Settings.load({"SCRIBE_ENV_FILE": str(f)}).jwt_audience == "fromfile" and Settings.load({"SCRIBE_ENV_FILE": ""}).production


def test_an_unreadable_env_file_stops_only_this_part(tmp_path):
    f = tmp_path / ".env"
    f.write_bytes(bytes([255, 254, 0]) + b"bad")
    with pytest.raises(SettingsError):
        Settings.load({}, f)
    assert Api.from_env().problem == "database"


def test_the_example_file_has_no_values():
    from pathlib import Path
    lines = (Path(__file__).parent.parent / ".env.example").read_text(encoding="utf-8").splitlines()
    assert any("SCRIBE_DATABASE_URL" in x for x in lines)
    assert all(not x.strip() or x.startswith("#") or x.endswith("=") for x in lines)


# --- development sign-in -------------------------------------------------------------------------------

@pytest.fixture
def use():
    """Give the real app other settings for one test."""
    made = []

    def go(s: Settings | None, **kw) -> TestClient:
        app.state.api_v1 = Api(s, **kw) if s else None
        made.append(app.state.api_v1)
        return TestClient(app, raise_server_exceptions=False)

    yield go
    for a in made:
        if a:
            a.close()
    app.state.api_v1 = None


def test_dev_tokens_have_the_supabase_shape():
    dev = DevSignIn()
    t = dev.issue("Ann@Example.org")["access_token"]
    payload = json.loads(__import__("base64").urlsafe_b64decode(t.split(".")[1] + "=="))
    assert set(claims()) - {"phone"} <= set(payload)
    assert payload["aud"] == payload["role"] == "authenticated" and payload["exp"] - payload["iat"] <= 3600
    who = dev.verifier.verify(t)
    assert who.email == "ann@example.org" and who.user_id == dev.verifier.verify(dev.issue("ann@example.org")["access_token"]).user_id
    assert who.user_id != dev.verifier.verify(dev.issue("bea@example.org")["access_token"]).user_id


def test_dev_tokens_are_worth_nothing_elsewhere():
    t = DevSignIn().issue("ann@example.org")["access_token"]
    for v in (SYM, ASYM, BOTH, DevSignIn().verifier):  # the last one: another process, or this one restarted
        assert refused(v, t) == "invalid"
    same_issuer = Verifier(DevSignIn.ISSUER, secret=SECRET.encode())
    assert refused(same_issuer, t) == "invalid"


def test_dev_sign_in_is_off_by_default(use):
    t = DevSignIn().issue("ann@example.org")["access_token"]
    for s in (settings(database_url=PG), settings(database_url=PG, production=False)):
        c = use(s)
        assert c.post("/api/v1/auth/dev/sign-in", json={"email": "ann@example.org"}).status_code == 404
        r = c.get("/api/v1/me", headers={"Authorization": f"Bearer {t}"})
        assert (r.status_code, r.json()["code"], r.json()["reason"]) == (401, "unauthenticated", "invalid")


def test_dev_sign_in_is_refused_in_production(monkeypatch, use):
    for k, v in {"SCRIBE_ENV": "production", "SCRIBE_DEV_AUTH": "1", "SCRIBE_DATABASE_URL": PG}.items():
        monkeypatch.setenv(k, v)
    c = use(None)
    for r in (c.post("/api/v1/auth/dev/sign-in", json={"email": "a@b.example"}), c.get("/api/v1/me"), c.get("/api/v1/ready")):
        assert (r.status_code, r.json()["code"], r.json()["reason"]) == (503, "not_configured", "settings")
    assert c.get("/v1/health").status_code == 200
    with pytest.raises(SettingsError):  # and not only by way of the environment
        Api(Settings(database_url=PG, dev_auth=True, production=True))


def test_dev_sign_in_when_on(use):
    c = use(Settings(database_url=PG, dev_auth=True, production=False))
    r = c.post("/api/v1/auth/dev/sign-in", json={"email": "ann@example.org"})
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store" and r.json()["token_type"] == "bearer" and r.json()["development"] is True
    for bad in ({}, {"email": ""}, {"email": "x"}, {"email": 1}, {"email": "a@b", "role": "service_role"}, {"email": "a b@c.example"}, {"email": "a" * 400 + "@b.example"}, []):
        assert c.post("/api/v1/auth/dev/sign-in", json=bad).status_code == 422
    assert c.post("/api/v1/auth/dev/sign-in", content='{"email":"a@b.example"}', headers={"content-type": "text/plain"}).status_code == 422
    assert c.get("/api/v1/me", headers={"Authorization": f"Bearer {hs()}"}).json()["reason"] == "invalid"


# --- without a database, and the header ----------------------------------------------------------------

def test_without_a_database_the_service_still_works(use, monkeypatch):
    monkeypatch.delenv("SCRIBE_DATABASE_URL", raising=False)
    c = use(None)
    for call in (c.get("/api/v1/ready"), c.get("/api/v1/me"), c.patch("/api/v1/me", json={}), c.get("/api/v1/me/preferences"),
                 c.patch("/api/v1/me/preferences", json={}), c.get("/api/v1/me", headers={"Authorization": f"Bearer {hs()}"})):
        assert (call.status_code, call.json()["code"], call.json()["reason"]) == (503, "not_configured", "database")
        assert call.headers["content-type"] == "application/problem+json"
    assert c.get("/v1/health").json()["status"] == "ok"
    assert c.get("/v1/keys").status_code == 200
    assert c.post("/v1/documents", json={"mode": "practice"}).status_code == 201


def test_a_database_without_auth_settings(use):
    r = use(Settings(database_url=PG)).get("/api/v1/me", headers={"Authorization": f"Bearer {hs()}"})
    assert (r.status_code, r.json()["code"], r.json()["reason"]) == (503, "not_configured", "auth")


def test_a_database_that_is_down(use):
    c = use(settings(database_url="postgresql://scribe_app:hunter2@127.0.0.1:1/scribe"))
    r = c.get("/api/v1/me", headers={"Authorization": f"Bearer {hs()}"})
    assert (r.status_code, r.json()["code"]) == (503, "database_unavailable") and "hunter2" not in r.text and "127.0.0.1" not in r.text
    r = c.get("/api/v1/ready")
    assert r.status_code == 503 and r.json()["checks"]["database"] == "unreachable" and "hunter2" not in r.text
    assert c.get("/v1/health").status_code == 200


def test_the_authorization_header(use):
    c = use(settings(database_url=PG))
    for headers, reason in (({}, "missing"), ({"Authorization": ""}, "missing"), ({"Authorization": "Bearer"}, "invalid"), ({"Authorization": f"Basic {hs()}"}, "invalid"),
                            ({"Authorization": hs()}, "invalid"), ({"Authorization": f"Bearer  {hs()}"}, "invalid"), ({"Authorization": f"Bearer {hs()} x"}, "invalid"),
                            ({"Authorization": f"Bearer {hs(exp=NOW - 99)}"}, "expired"), ({"Authorization": f"Bearer {hs()}, Bearer {hs()}"}, "invalid")):
        r = c.get("/api/v1/me", headers=headers)
        assert (r.status_code, r.json()["code"], r.json()["reason"]) == (401, "unauthenticated", reason), headers
        assert r.headers["www-authenticate"] == "Bearer"
    r = c.get("/api/v1/me", headers=[("Authorization", f"Bearer {hs()}"), ("Authorization", f"Bearer {hs()}")])
    assert r.status_code == 401
    for where in (f"?access_token={hs()}", f"?token={hs()}"):
        assert c.get("/api/v1/me" + where).json()["reason"] == "missing"
    assert c.get("/api/v1/me", headers={"Cookie": f"sb-access-token={hs()}"}).json()["reason"] == "missing"


def test_exam_credentials_are_refused_everywhere(use):
    c = use(Settings(database_url=PG, dev_auth=True, production=False))
    paths = [(m, p) for p, ms in app.openapi()["paths"].items() for m in ms if p.startswith("/api/v1")]
    assert len(paths) == 6 + 18 + 13 + 22 + 26  # accounts, documents, the compiler; exports, oral defence, knowledge graph, own data and closing; exams
    for method, path in paths:
        # the candidate's calls of a sitting are the only ones that take its token; the secret of an examiner is refused there too
        sitting = path.startswith("/api/v1/exams/{exam}/") and (path.rpartition("/")[2] in ("words", "submit", "integrity") or (method == "get" and path.endswith("{question}")))
        for header in ("X-Scribe-Examiner",) if sitting else ("X-Scribe-Policy", "X-Scribe-Examiner"):
            for value in ("", "v1.x.y"):
                r = c.request(method, path, json={"email": "ann@example.org"}, headers={header: value, "Authorization": f"Bearer {hs()}"})
                assert (r.status_code, r.json()["code"], r.json()["reason"]) == (403, "policy_forbidden", "exam_credentials"), path


def test_jwks_down_is_a_503(use):
    def down(_):
        raise JwksUnavailable("down")
    c = use(settings(database_url=PG, jwt_secret=None, jwks_url="https://x.example"), jwks_fetch=down)
    r = c.get("/api/v1/me", headers={"Authorization": f"Bearer {es()}"})
    assert (r.status_code, r.json()["code"]) == (503, "auth_unavailable")


def test_nothing_secret_is_logged_or_answered(use, caplog):
    caplog.set_level(logging.DEBUG)
    c = use(settings(database_url="postgresql://scribe_app:hunter2@127.0.0.1:1/scribe"))
    good, forged = hs(), raw({"alg": "none"}, claims(), nothing)
    texts = [c.get("/api/v1/me", headers={"Authorization": f"Bearer {t}"}).text for t in (good, forged, hs(exp=1))]
    texts.append(c.get("/api/v1/ready").text)
    for needle in (good, forged, good.split(".")[1], SECRET, "hunter2"):
        assert needle not in caplog.text and all(needle not in t for t in texts)


# --- CORS ----------------------------------------------------------------------------------------------

def preflight(c, path, origin, method="PATCH", headers="authorization,content-type"):
    return c.options(path, headers={"Origin": origin, "Access-Control-Request-Method": method, "Access-Control-Request-Headers": headers})


def test_a_browser_may_read_what_an_export_says_of_itself_and_send_a_policy_token(use):
    c = use(None)
    shown = lambda path, origin: {h.strip().lower() for h in c.get(path, headers={"Origin": origin}).headers["access-control-expose-headers"].split(",")}  # noqa: E731
    assert shown("/api/v1/me", "http://localhost:3000") == {"content-disposition", "retry-after", "x-content-sha256", "x-scribe-typed-equations"}
    assert "x-scribe-typed-equations" not in shown("/v1/health", "http://localhost:5173")  # /v1 as it was
    assert preflight(c, "/api/v1/exams/x/submit", "http://localhost:3000", "POST", "authorization,content-type,x-scribe-policy").status_code == 200
    assert preflight(c, "/api/v1/exams/x/submit", "http://localhost:3000", "POST", "x-scribe-examiner").status_code == 400


def test_cors_of_the_two_apis_is_separate(use):
    c = use(None)
    r = preflight(c, "/api/v1/me", "http://localhost:3000")
    assert r.status_code == 200 and r.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "access-control-allow-credentials" not in r.headers
    assert preflight(c, "/api/v1/me", "http://localhost:5173").status_code == 400
    assert preflight(c, "/api/v1/me", "https://evil.example").status_code == 400
    assert preflight(c, "/api/v1/me", "null").status_code == 400
    # /v1 is as it was: neither the new origin nor the Authorization header
    assert preflight(c, "/v1/documents", "http://localhost:3000", "POST", "content-type").status_code == 400
    assert preflight(c, "/v1/documents", "http://localhost:5173", "POST", "authorization").status_code == 400
    assert preflight(c, "/v1/documents", "http://localhost:5173", "POST", "content-type").status_code == 200
    r = c.get("/api/v1/me", headers={"Origin": "http://localhost:3000"})
    assert r.status_code == 503 and r.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "access-control-allow-origin" not in c.get("/api/v1/me", headers={"Origin": "https://evil.example"}).headers
