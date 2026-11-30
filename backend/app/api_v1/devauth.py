"""Development sign-in: anyone can sign in as anyone. Off by default, and refused in production (settings.py).

The key is random, lives in this process only, and is thrown away with it. So a token is worth nothing to a service
where this is off, to another process, or after a restart.
"""
from __future__ import annotations

import re
import secrets
import time
from typing import Any
from uuid import NAMESPACE_URL, uuid4, uuid5

import jwt

from .tokens import Verifier

TTL = 3600
_EMAIL = re.compile(r"[^@\s]{1,64}@[^@\s]{1,250}\.[^@\s.]{1,60}")


class DevSignIn:
    ISSUER = "http://localhost/scribe-development/auth/v1"

    def __init__(self, audience: str = "authenticated"):
        self._secret, self._audience = secrets.token_bytes(32), audience
        self.verifier = Verifier(self.ISSUER, audience, secret=self._secret)

    def issue(self, email: str) -> dict[str, Any]:
        email = email.strip().lower()
        if len(email) > 320 or not email.isprintable() or not _EMAIL.fullmatch(email):
            raise ValueError("email")
        sub, now = str(uuid5(NAMESPACE_URL, f"scribe-development:{email}")), int(time.time())
        claims = {"iss": self.ISSUER, "aud": self._audience, "sub": sub, "role": "authenticated", "iat": now, "exp": now + TTL, "email": email,
                  "app_metadata": {"provider": "development"}, "user_metadata": {}, "aal": "aal1", "session_id": str(uuid4()), "is_anonymous": False}
        return {"access_token": jwt.encode(claims, self._secret, algorithm="HS256"), "token_type": "bearer", "expires_in": TTL,
                "expires_at": now + TTL, "user": {"id": sub, "email": email}, "development": True}
