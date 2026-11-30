"""The public keys of the sign-in service (Supabase's /.well-known/jwks.json). Fetched rarely, cached, and checked before use."""
from __future__ import annotations

import json
import threading
import time
import urllib.request
from collections.abc import Callable
from typing import Any

import jwt

MAX_BYTES = 64 * 1024
FRESH = 600  # seconds a fetched set is used without asking again
COOLDOWN = 30  # seconds between two fetches, whatever tokens ask for
MAX_STALE = 3600  # when the server cannot be reached, the oldest set that is still believed
TIMEOUT = 5
SHAPES = {"ES256": ("EC", "P-256"), "RS256": ("RSA", None)}
MIN_RSA_BITS = 2048


class JwksUnavailable(Exception):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_: Any) -> None:
        return None


def fetch(url: str) -> bytes:
    try:
        opener = urllib.request.build_opener(_NoRedirect())
        with opener.open(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=TIMEOUT) as r:
            data = r.read(MAX_BYTES + 1)
    except (OSError, ValueError):  # URLError is an OSError
        raise JwksUnavailable("the key server cannot be reached") from None
    if len(data) > MAX_BYTES:
        raise JwksUnavailable("the key document is too large")
    return data


class Jwks:
    def __init__(self, url: str, fetch: Callable[[str], bytes] = fetch, clock: Callable[[], float] = time.monotonic):
        self._url, self._fetch, self._clock = url, fetch, clock
        self._lock = threading.Lock()
        self._keys: list[dict] | None = None
        self._loaded = self._tried = float("-inf")

    def _load(self) -> None:
        self._tried = self._clock()
        try:
            doc = json.loads(self._fetch(self._url))
            keys = doc["keys"] if isinstance(doc, dict) else None
        except (ValueError, KeyError, RecursionError):
            keys = None
        if not isinstance(keys, list):
            raise JwksUnavailable("the key document is not a JWKS")
        self._keys = [k for k in keys if isinstance(k, dict)]
        self._loaded = self._clock()

    def _matching(self, kid: str, alg: str) -> list[dict]:
        kty, crv = SHAPES[alg]

        def fits(k: dict) -> bool:
            ops = k.get("key_ops", ["verify"])
            return (k.get("kid") == kid and k.get("kty") == kty and k.get("crv") == crv and k.get("alg", alg) == alg
                    and k.get("use", "sig") == "sig" and isinstance(ops, list) and "verify" in ops)
        return [k for k in self._keys or [] if fits(k)]

    def key(self, kid: str, alg: str) -> Any | None:
        """The public key with this id for this algorithm, or None. Raises JwksUnavailable when that cannot be known."""
        with self._lock:
            now = self._clock()
            wanted = now - self._loaded > FRESH or not self._matching(kid, alg)
            if wanted and now - self._tried >= COOLDOWN:
                try:
                    self._load()
                except JwksUnavailable:
                    if self._keys is None:
                        raise
            if self._keys is None or self._clock() - self._loaded > MAX_STALE:
                raise JwksUnavailable("the keys could not be fetched")
            found = self._matching(kid, alg)
        if len(found) != 1:  # two keys with one id: no way to tell which is meant
            return None
        try:
            key = jwt.PyJWK.from_dict({k: v for k, v in found[0].items() if k in ("kty", "crv", "x", "y", "n", "e", "kid")}, alg).key
        except Exception:
            return None
        if alg == "RS256" and key.key_size < MIN_RSA_BITS:
            return None
        return key
