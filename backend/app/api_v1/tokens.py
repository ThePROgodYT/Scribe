"""Supabase-shaped access tokens: signature first, then every claim. The caller learns only: missing, expired or invalid."""
from __future__ import annotations

import re
import time
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import jwt

from ..trust.canonical import JsonError, loads
from ..trust.keys import unb64url
from .jwks import Jwks

MAX_TOKEN = 8192
LEEWAY = 10  # seconds of clock difference
MAX_TIME = 2**40
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_JWS = jwt.PyJWS()


class TokenError(Exception):
    def __init__(self, reason: str = "invalid"):
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Principal:
    user_id: UUID
    email: str | None = None


def _email(v: Any) -> str | None:
    # shown to its owner only; nothing is decided by it
    ok = isinstance(v, str) and 0 < len(v) <= 320 and not any(unicodedata.category(c)[0] in "CZ" for c in v)
    return v if ok else None


def _time(claims: dict, name: str) -> float:
    v = claims.get(name)
    if type(v) not in (int, float) or not abs(v) < MAX_TIME or v != int(v):  # whole seconds, in a sane range
        raise TokenError()
    return v


class Verifier:
    """The algorithm is bound to the kind of key we hold: HS256 only with the secret, ES256 and RS256 only with the JWKS."""

    def __init__(self, issuer: str, audience: str = "authenticated", secret: bytes | None = None, jwks: Jwks | None = None,
                 clock: Callable[[], float] = time.time):
        self._issuer, self._audience, self._secret, self._jwks, self._clock = issuer, audience, secret, jwks, clock

    def __repr__(self) -> str:
        return "Verifier()"

    def verify(self, token: str) -> Principal:
        """Raises TokenError, or JwksUnavailable when the keys cannot be fetched."""
        try:
            if not token.isascii() or len(token) > MAX_TOKEN:
                raise TokenError()
            parts = [unb64url(p) for p in token.split(".")]  # one spelling only, before a library is more generous
            if len(parts) != 3:
                raise TokenError()
            head = loads(parts[0], 8)
            key = self._key(head)
            claims = loads(_JWS.decode_complete(token, key, algorithms=[head["alg"]])["payload"], 32)
        except (ValueError, JsonError, jwt.PyJWTError, TypeError):
            raise TokenError() from None
        return self._principal(claims)

    def _key(self, head: Any) -> Any:
        if not isinstance(head, dict) or "crit" in head or "b64" in head:
            raise TokenError()
        alg, kid = head.get("alg"), head.get("kid")
        if alg == "HS256" and self._secret is not None:
            return self._secret
        if alg in ("ES256", "RS256") and self._jwks is not None and isinstance(kid, str) and 0 < len(kid) <= 200:
            key = self._jwks.key(kid, alg)
            if key is not None:
                return key
        raise TokenError()

    def _principal(self, c: Any) -> Principal:
        if not isinstance(c, dict):
            raise TokenError()
        now, exp, iat = self._clock(), _time(c, "exp"), _time(c, "iat")
        aud, sub = c.get("aud"), c.get("sub")
        auds = [aud] if isinstance(aud, str) else aud
        if not (
            c.get("iss") == self._issuer
            and isinstance(auds, list) and all(isinstance(a, str) for a in auds) and self._audience in auds
            and c.get("role") == "authenticated"
            and c.get("is_anonymous", False) is False
            and isinstance(sub, str) and _UUID.fullmatch(sub) and UUID(sub).int
            and iat <= now + LEEWAY
            and ("nbf" not in c or _time(c, "nbf") <= now + LEEWAY)
        ):
            raise TokenError()
        if exp <= now - LEEWAY:
            raise TokenError("expired")
        return Principal(UUID(sub), _email(c.get("email")))
