"""Settings of /api/v1, from the environment or backend/.env (the environment wins). Errors name the variable, never its value."""
from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values
from sqlalchemy.engine import make_url

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
LOOPBACK = {"localhost", "127.0.0.1", "::1"}
MIN_SECRET = 32  # bytes: the size of an HS256 digest


class SettingsError(Exception):
    """A setting is unusable. The message names the variable and never quotes it."""


def is_local(url: str) -> bool:
    u = make_url(url)
    # a host in the query string would win over the one in front
    return u.host in LOOPBACK and not {"host", "hostaddr", "service"} & set(u.query)


TRANSACTION_POOLER = "6543"  # Supabase's two transaction poolers listen there


def role_of(url: str) -> str:
    """The database role: Supabase's shared pooler wants it as role.project_ref."""
    return (make_url(url).username or "").partition(".")[0]


def _check_database_url(name: str, value: str, env: Mapping[str, str]) -> None:
    try:
        u = make_url(value)
    except Exception:
        raise SettingsError(f"{name} is not a database URL.") from None
    if u.drivername not in ("postgresql", "postgres", "postgresql+psycopg") or not u.username or not u.database:
        raise SettingsError(f"{name} must be postgresql://user:password@host/database.")
    if not is_local(value) and u.query.get("sslmode") not in ("verify-ca", "verify-full"):
        # sslmode=require encrypts without checking who the server is
        raise SettingsError(f"{name} leaves this machine: add sslmode=verify-full (or verify-ca), and sslrootcert if the CA is private.")
    if is_local(value):
        return
    if "service" in u.query:
        raise SettingsError(f"{name} must name its host and port itself, not a service.")
    ports = [str(u.port)] if u.port else []
    for v in (u.query.get("port", ()), u.query.get("host", ())):
        ports += [p.rpartition(":")[2].strip() for x in ([v] if isinstance(v, str) else v) for p in x.split(",")]
    if TRANSACTION_POOLER in (ports or [(env.get("PGPORT") or "").strip()]):
        # each transaction may get another server connection, so what a request leaves on its own (a temporary table, a
        # cursor, a session setting) is not removed by the DISCARD ALL sent after it, and another user may find it
        raise SettingsError(f"{name} names port 6543, a transaction pooler: use the session pooler or a direct connection (port 5432).")
    if (u.host or "").endswith(".pooler.supabase.com") and "." not in u.username:
        raise SettingsError(f"{name}: the shared pooler needs the user name as role.project_ref.")
    _check_ca(name, u.query.get("sslrootcert"))


def _check_ca(name: str, path: str | tuple[str, ...] | None) -> None:
    if path in (None, "system"):
        return
    try:
        good = isinstance(path, str) and b"-----BEGIN CERTIFICATE-----" in Path(path).read_bytes()[:1_000_000]
    except (OSError, ValueError):
        good = False
    if not good:
        raise SettingsError(f"{name}: sslrootcert must be the full path of a certificate file (PEM; on Windows with / instead of \\, and %2B for a +).")


def _check_web_url(name: str, value: str) -> str:
    try:
        u = urlsplit(value)
        ok = bool(u.hostname) and not u.username and (u.scheme == "https" or (u.scheme == "http" and u.hostname in LOOPBACK))
    except ValueError:
        ok = False
    if not ok:
        raise SettingsError(f"{name} must be an https URL.")
    return value


def _check_origin(value: str) -> str:
    try:
        u = urlsplit(value)
        ok = u.scheme in ("http", "https") and u.hostname and not (u.path or u.query or u.fragment or u.username or "*" in value)
    except ValueError:
        ok = False
    if not ok:
        raise SettingsError("SCRIBE_API_CORS_ORIGINS must list whole origins such as https://app.example, and no wildcard.")
    return value


@dataclass(frozen=True)
class Settings:
    database_url: str | None = field(default=None, repr=False)
    migration_url: str | None = field(default=None, repr=False)
    compiler_url: str | None = field(default=None, repr=False)
    eraser_url: str | None = field(default=None, repr=False)
    exam_url: str | None = field(default=None, repr=False)
    ai_key: str | None = field(default=None, repr=False)
    jwt_issuer: str | None = None
    jwt_audience: str = "authenticated"
    jwks_url: str | None = None
    jwt_secret: bytes | None = field(default=None, repr=False)
    dev_auth: bool = False
    production: bool = True
    cors_origins: list[str] = field(default_factory=lambda: ["http://localhost:3000"])

    def __post_init__(self) -> None:
        if self.dev_auth:
            if self.production:
                raise SettingsError("SCRIBE_DEV_AUTH is refused in production (SCRIBE_ENV is production unless it says development).")
            if self.jwt_secret or self.jwks_url:
                raise SettingsError("SCRIBE_DEV_AUTH cannot be used together with a real sign-in service.")
            if any(u and not is_local(u) for u in (self.database_url, self.compiler_url, self.eraser_url, self.exam_url)):
                raise SettingsError("SCRIBE_DEV_AUTH only works with a database on this machine.")
        if self.jwt_secret is not None and len(self.jwt_secret) < MIN_SECRET:
            raise SettingsError(f"SCRIBE_JWT_SECRET must be at least {MIN_SECRET} bytes.")
        if (self.jwt_secret or self.jwks_url) and not self.jwt_issuer:
            raise SettingsError("SCRIBE_JWT_ISSUER is needed to check tokens.")

    @classmethod
    def load(cls, env: Mapping[str, str] | None = None, env_file: Path | str | None = "default") -> Settings:
        real = dict(os.environ if env is None else env)
        if env_file == "default":
            named = real.get("SCRIBE_ENV_FILE")
            env_file = ENV_FILE if named is None else named or None
        try:
            saved = dotenv_values(env_file, interpolate=False) if env_file and Path(env_file).is_file() else {}
        except (OSError, ValueError):
            raise SettingsError("The .env file cannot be read (SCRIBE_ENV_FILE).") from None
        merged = {**saved, **real}

        def get(name: str) -> str | None:
            return (merged.get(name) or "").strip() or None

        def choice(name: str, values: dict[str | None, bool]) -> bool:
            if get(name) not in values:
                raise SettingsError(f"{name} has an unknown value.")
            return values[get(name)]

        production = choice("SCRIBE_ENV", {None: True, "production": True, "development": False})
        dev_auth = choice("SCRIBE_DEV_AUTH", {None: False, "0": False, "1": True})
        database, migration = get("SCRIBE_DATABASE_URL"), get("SCRIBE_MIGRATION_DATABASE_URL")
        if database:
            _check_database_url("SCRIBE_DATABASE_URL", database, real)
        if migration:
            _check_database_url("SCRIBE_MIGRATION_DATABASE_URL", migration, real)
            if database and role_of(database) == role_of(migration):
                raise SettingsError("SCRIBE_MIGRATION_DATABASE_URL must use another role than SCRIBE_DATABASE_URL.")
        compiler, eraser, exam = (get(f"SCRIBE_{x}_DATABASE_URL") for x in ("COMPILER", "ERASER", "EXAM"))
        for name, url, others in (("SCRIBE_COMPILER_DATABASE_URL", compiler, (database, migration)), ("SCRIBE_ERASER_DATABASE_URL", eraser, (database, migration, compiler)),
                                  ("SCRIBE_EXAM_DATABASE_URL", exam, (database, migration, compiler, eraser))):
            if url:
                _check_database_url(name, url, real)
                if role_of(url) in {role_of(u) for u in others if u}:
                    raise SettingsError(f"{name} must use a role of its own.")
        issuer, jwks = get("SCRIBE_JWT_ISSUER"), get("SCRIBE_JWKS_URL")
        if supabase := get("SUPABASE_URL"):
            base = _check_web_url("SUPABASE_URL", supabase).rstrip("/") + "/auth/v1"
            issuer, jwks = issuer or base, jwks or base + "/.well-known/jwks.json"
        if jwks:
            _check_web_url("SCRIBE_JWKS_URL", jwks)
        secret, origins = get("SCRIBE_JWT_SECRET"), get("SCRIBE_API_CORS_ORIGINS")
        extra = {"cors_origins": [_check_origin(o.strip()) for o in origins.split(",") if o.strip()]} if origins else {}
        return cls(database_url=database, migration_url=migration, compiler_url=compiler, eraser_url=eraser, exam_url=exam, ai_key=get("ANTHROPIC_API_KEY"), jwt_issuer=issuer, jwt_audience=get("SCRIBE_JWT_AUDIENCE") or "authenticated",
                   jwks_url=jwks, jwt_secret=secret.encode() if secret else None, dev_auth=dev_auth, production=production, **extra)
