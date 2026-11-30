"""Supabase-shaped tokens for the tests, made by hand so that bad ones can be made too."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

from app.api_v1.settings import Settings

ISSUER = "https://project.example/auth/v1"
SECRET = "test-only-secret-" + "0123456789" * 3
USER = "a0000000-0000-4000-8000-00000000000a"

EC_KEY = ec.generate_private_key(ec.SECP256R1())
EC_OTHER = ec.generate_private_key(ec.SECP256R1())
EC_384 = ec.generate_private_key(ec.SECP384R1())
RSA_KEY = rsa.generate_private_key(65537, 2048)
RSA_SMALL = rsa.generate_private_key(65537, 1024)


def b64(x: bytes) -> str:
    return base64.urlsafe_b64encode(x).rstrip(b"=").decode()


def num(n: int, size: int | None = None) -> str:
    return b64(n.to_bytes(size or (n.bit_length() + 7) // 8, "big"))


def ec_jwk(key, kid: str, crv: str = "P-256", **kw) -> dict:
    p = key.public_key().public_numbers()
    size = (key.curve.key_size + 7) // 8
    return {"kty": "EC", "crv": crv, "kid": kid, "x": num(p.x, size), "y": num(p.y, size), "alg": "ES256", "use": "sig", "key_ops": ["verify"], "ext": True, **kw}


def rsa_jwk(key, kid: str, **kw) -> dict:
    p = key.public_key().public_numbers()
    return {"kty": "RSA", "kid": kid, "n": num(p.n), "e": num(p.e), "alg": "RS256", "use": "sig", **kw}


JWKS = {"keys": [ec_jwk(EC_KEY, "ec1"), rsa_jwk(RSA_KEY, "rsa1")]}


def claims(**kw: Any) -> dict:
    now = int(time.time())
    c = {"iss": ISSUER, "aud": "authenticated", "sub": USER, "role": "authenticated", "iat": now, "exp": now + 3600, "email": "ann@example.org",
         "phone": "", "app_metadata": {"provider": "email"}, "user_metadata": {}, "aal": "aal1", "session_id": "s", "is_anonymous": False, **kw}
    return {k: v for k, v in c.items() if v is not ...}


def sign_hs(msg: bytes, secret: str | bytes = SECRET, h=hashlib.sha256) -> bytes:
    return hmac.new(secret.encode() if isinstance(secret, str) else secret, msg, h).digest()


def sign_es(msg: bytes, key=EC_KEY) -> bytes:
    r, s = decode_dss_signature(key.sign(msg, ec.ECDSA(hashes.SHA256())))
    size = (key.curve.key_size + 7) // 8
    return r.to_bytes(size, "big") + s.to_bytes(size, "big")


def sign_rs(msg: bytes, key=RSA_KEY) -> bytes:
    return key.sign(msg, padding.PKCS1v15(), hashes.SHA256())


def raw(header: Any, payload: Any, sign=sign_hs) -> str:
    """Header and payload may be dicts or the exact JSON text."""
    parts = [b64((x if isinstance(x, str) else json.dumps(x)).encode()) for x in (header, payload)]
    msg = ".".join(parts).encode()
    return f"{msg.decode()}.{b64(sign(msg))}"


def hs(**kw: Any) -> str:
    return raw({"alg": "HS256", "typ": "JWT"}, claims(**kw))


def es(kid: str = "ec1", **kw: Any) -> str:
    return raw({"alg": "ES256", "typ": "JWT", "kid": kid}, claims(**kw), sign_es)


def rs(kid: str = "rsa1", **kw: Any) -> str:
    return raw({"alg": "RS256", "typ": "JWT", "kid": kid}, claims(**kw), sign_rs)


def bearer(user: str, **kw: Any) -> dict[str, str]:
    return {"Authorization": f"Bearer {hs(sub=user, **kw)}"}


def settings(**kw: Any) -> Settings:
    return Settings(**{"jwt_issuer": ISSUER, "jwt_secret": SECRET.encode(), **kw})
