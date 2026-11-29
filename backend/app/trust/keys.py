"""The Ed25519 signing key and the two things it signs: session policy tokens and audit digests.

The key comes from SCRIBE_SIGNING_KEY (base64 of the 32-byte seed), or from a file. The file is created on
first run, in a git-ignored directory, with a warning that it is a development key. The key is never logged.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import logging
import os
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

log = logging.getLogger("scribe.trust")

# signed messages are prefixed, so a signature made for one purpose is never valid for another
POLICY = b"scribe-policy@1\n"
AUDIT = b"scribe-audit@1\n"


class KeyError_(Exception):
    """No usable signing key. The message never contains key material."""


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64url(text: str) -> bytes:
    """Strict: no padding, no stray characters, one spelling only. Raises ValueError."""
    try:
        data = base64.b64decode(text.encode("ascii") + b"=" * (-len(text) % 4), altchars=b"-_", validate=True)
    except (binascii.Error, UnicodeEncodeError):
        raise ValueError("not base64url") from None
    if b64url(data) != text:
        raise ValueError("not base64url")
    return data


class Signer:
    def __init__(self, seed: bytes):
        if len(seed) != 32:
            raise KeyError_("The signing key must be 32 bytes.")
        self._key = Ed25519PrivateKey.from_private_bytes(seed)
        self.public = self._key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        self.kid = hashlib.sha256(self.public).hexdigest()[:16]

    def __repr__(self) -> str:
        return f"Signer(kid={self.kid})"

    def sign(self, purpose: bytes, message: bytes) -> bytes:
        return self._key.sign(purpose + message)

    def verify(self, purpose: bytes, message: bytes, signature: bytes) -> bool:
        try:
            self._key.public_key().verify(signature, purpose + message)
            return True
        except (InvalidSignature, ValueError):
            return False


def _decode(text: str, where: str) -> Signer:
    try:
        return Signer(base64.b64decode(text.strip(), validate=True))
    except (binascii.Error, ValueError, KeyError_):
        raise KeyError_(f"The signing key in {where} is not the base64 of a 32-byte seed.") from None


def load_signer(env_value: str | None, path: Path) -> Signer:
    if env_value is not None and env_value.strip():
        return _decode(env_value, "SCRIBE_SIGNING_KEY")
    try:
        return _decode(path.read_text(encoding="ascii"), str(path))
    except FileNotFoundError:
        pass
    except (OSError, UnicodeDecodeError):
        raise KeyError_("The signing key file cannot be read.") from None
    seed = os.urandom(32)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:  # another process created it first
        return load_signer(env_value, path)
    with os.fdopen(fd, "wb") as f:
        f.write(base64.b64encode(seed))
    log.warning("No signing key was configured. A DEVELOPMENT Ed25519 key was created at %s. Anyone who can read "
                "that file can forge exam tokens: set SCRIBE_SIGNING_KEY for anything but a demo.", path)
    return Signer(seed)
