"""The passwords of the roles on a hosted database, without a clear password in any SQL.

    python -m devtools.scram             makes backend/.scribe/hosted-passwords (git-ignored) and prints two ALTER ROLE statements
    python -m devtools.scram compiler    the same for the third role, scribe_compiler: hosted-password-compiler, and one statement

The statements hold SCRAM-SHA-256 verifiers, computed here, in the form PostgreSQL stores. Nothing is sent anywhere.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import sys
from pathlib import Path

SAVED = Path(__file__).resolve().parent.parent / ".scribe" / "hosted-passwords"
ROLES = ("scribe_owner", "scribe_app")
COMPILER, ERASER, EXAM = "scribe_compiler", "scribe_eraser", "scribe_exam"


def verifier(password: str, salt: bytes | None = None, rounds: int = 4096) -> str:
    """What PostgreSQL stores for this password. Plain letters and digits only, so that there is nothing to normalise."""
    if not re.fullmatch(r"[0-9A-Za-z]{16,}", password):
        raise ValueError("16 or more plain letters and digits")
    salt = salt or secrets.token_bytes(16)
    salted = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, rounds)
    client = hashlib.sha256(hmac.digest(salted, b"Client Key", "sha256")).digest()
    server = hmac.digest(salted, b"Server Key", "sha256")
    s, c, v = (base64.b64encode(x).decode() for x in (salt, client, server))
    return f"SCRAM-SHA-256${rounds}:{s}${c}:{v}"


def alter_role(role: str, password: str) -> str:
    if role not in (*ROLES, COMPILER, ERASER, EXAM):
        raise ValueError("not one of the roles")
    return f"alter role {role} password '{verifier(password)}';"


def compiler(role: str = COMPILER) -> int:
    word = role.removeprefix("scribe_")
    saved = SAVED.with_name(f"hosted-password-{word}")
    if saved.exists():
        print(f"{saved} exists and was left alone. Delete it yourself to make a new password.")
        return 1
    password = secrets.token_hex(24)
    saved.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(saved, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as f:
        f.write("# Copy this line into backend/.env and fill in PROJECT_REF, POOLER_HOST and the path, as in the other two. Then delete this file.\n"
                f"SCRIBE_{word.upper()}_DATABASE_URL=postgresql://{role}.PROJECT_REF:{password}@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/FULL/PATH/OF/THE/CA.crt\n")
    print(f"The password is in {saved} (git-ignored), and nowhere else. Run this statement in the SQL editor:\n\n{alter_role(role, password)}")
    return 0


def main() -> int:
    if SAVED.exists():
        print(f"{SAVED} exists and was left alone. Delete it yourself to make new passwords.")
        return 1
    made = {r: secrets.token_hex(24) for r in ROLES}
    tail = "@POOLER_HOST:5432/postgres?sslmode=verify-full&sslrootcert=C:/FULL/PATH/OF/THE/CA.crt"
    SAVED.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(SAVED, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="ascii") as f:
        f.write("# Copy these two lines into backend/.env and fill in PROJECT_REF, POOLER_HOST and the path. Then delete this file.\n"
                f"SCRIBE_DATABASE_URL=postgresql://scribe_app.PROJECT_REF:{made['scribe_app']}{tail}\n"
                f"SCRIBE_MIGRATION_DATABASE_URL=postgresql://scribe_owner.PROJECT_REF:{made['scribe_owner']}{tail}\n")
    print(f"The passwords are in {SAVED} (git-ignored), and nowhere else. Run these two statements in the SQL editor:\n")
    for r in ROLES:
        print(alter_role(r, made[r]))
    return 0


if __name__ == "__main__":
    sys.exit(compiler(f"scribe_{sys.argv[1]}") if sys.argv[1:] in (["compiler"], ["eraser"], ["exam"]) else main())
