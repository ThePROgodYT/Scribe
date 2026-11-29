"""Signed session policy tokens (X-Scribe-Policy): `v1.<base64url claims>.<base64url signature>`.

A token says who may act in which session; it never overrides server state. Each call re-checks everything:
signature, key id, session, role, mode, capabilities, expiry, issue record and revocation. Anything missing,
malformed or unexpected is refused.
"""
from __future__ import annotations

import secrets
from dataclasses import dataclass
from typing import Any

from .canonical import JsonError, canonical, loads
from .errors import Refusal, forbidden
from .keys import POLICY, Signer, b64url, unb64url
from .policy import MATRIX
from .repo import SessionRow, Tx

ROLES = ("candidate", "examiner")
_CLAIMS = {"v": int, "kid": str, "jti": str, "sid": str, "role": str, "mode": str, "caps": list, "cand": str,
           "comp": (int, float, type(None)), "iat": int, "exp": int}
MAX_LEN = 4096
SKEW_MS = 60_000


@dataclass(frozen=True)
class Grant:
    """What a verified token allows. `closed`: genuine, but the candidate's part is over."""
    role: str
    jti: str
    closed: bool = False


def _refuse(reason: str, detail: str) -> Refusal:
    return forbidden(detail, reason=reason)


def issue(signer: Signer, tx: Tx, *, session: SessionRow, role: str, candidate: str, comp: float | None,
          now: int, ttl_ms: int) -> tuple[str, int]:
    """Mint a token; it replaces any earlier one for the same role."""
    jti, exp = secrets.token_hex(16), now + ttl_ms
    claims = {"v": 1, "kid": signer.kid, "jti": jti, "sid": session.id, "role": role, "mode": session.mode,
              "caps": sorted(MATRIX[session.mode]), "cand": candidate, "comp": comp if role == "candidate" else None,
              "iat": now, "exp": exp}
    tx.revoke_tokens(session.id, role, "replaced", now)
    tx.add_token(jti, session.id, role, exp, now)
    payload = canonical(claims).encode()
    return f"v1.{b64url(payload)}.{b64url(signer.sign(POLICY, payload))}", exp


def _claims(signer: Signer, token: str) -> dict[str, Any]:
    bad = _refuse("token_invalid", "The session policy token is not valid.")
    if len(token) > MAX_LEN:
        raise bad
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        raise bad
    try:
        payload, sig = unb64url(parts[1]), unb64url(parts[2])
        if not signer.verify(POLICY, payload, sig):
            raise bad
        claims = loads(payload)
    except (ValueError, JsonError):
        raise bad from None
    if not isinstance(claims, dict) or claims.keys() != _CLAIMS.keys():
        raise bad
    if any(not isinstance(claims[k], t) or isinstance(claims[k], bool) for k, t in _CLAIMS.items()):
        raise bad
    if claims["v"] != 1 or claims["kid"] != signer.kid:
        raise bad
    return claims


def check(signer: Signer, tx: Tx, header: list[str], *, session: SessionRow, comp: float, now: int,
          roles: tuple[str, ...]) -> Grant:
    if len(header) != 1 or not header[0]:
        raise _refuse("token_missing", "This exam call needs exactly one session policy token (X-Scribe-Policy).")
    c = _claims(signer, header[0])
    if c["sid"] != session.id:
        raise _refuse("token_wrong_session", "The session policy token is for another session.")
    if c["mode"] != session.mode or c["caps"] != sorted(MATRIX[session.mode]):
        raise _refuse("token_wrong_mode", "The session policy token does not match the mode of this session.")
    if c["role"] not in ROLES:
        raise _refuse("token_invalid", "The session policy token is not valid.")
    if c["exp"] <= now or c["iat"] > now + SKEW_MS:
        raise _refuse("token_expired", "The session policy token has expired.")
    known = tx.token(c["jti"])
    if known is None or known[0] != session.id or known[1] != c["role"]:
        raise _refuse("token_invalid", "The session policy token is not valid.")
    if known[2] == "replaced":
        raise _refuse("token_revoked", "The session policy token was replaced by a newer one.")
    if c["role"] not in roles:
        raise _refuse("wrong_role", f"This is for the {' or '.join(roles)}, not the {c['role']}.")
    if c["role"] == "candidate" and c["comp"] != comp:
        raise _refuse("token_stale_policy", "The session policy changed after this token was issued. Ask the examiner for a new one.")
    return Grant(c["role"], c["jti"], closed=known[2] == "closed")
