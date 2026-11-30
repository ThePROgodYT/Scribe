"""The /api/v1 endpoints: who is calling, strict bodies, and nothing else. What they do is in accounts.py."""
from __future__ import annotations

import logging
import threading
import unicodedata
from collections.abc import Callable
from typing import Annotated, Any, Literal

import psycopg
from fastapi import APIRouter, Depends, Request
from fastapi.exceptions import RequestValidationError
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import exc, text

from ..trust.api import Json, body
from . import accounts, jwks, migrate, rls
from .db import Database, UnsafeRole
from .devauth import DevSignIn
from .errors import ApiError, not_configured, unauthenticated
from .models import SPEECH_RATES
from .settings import Settings, SettingsError
from .tokens import Principal, TokenError, Verifier

log = logging.getLogger("scribe.api_v1")


def no_exam_credentials(request: Request) -> None:
    """An exam credential opens nothing here, so a call that carries one is a mistake or worse (as in /v1/parse)."""
    if "x-scribe-policy" in request.headers or "x-scribe-examiner" in request.headers:
        raise ApiError("policy_forbidden", "Exam credentials are not accepted here.", reason="exam_credentials")


router = APIRouter(prefix="/api/v1", dependencies=[Depends(no_exam_credentials)])
_once = threading.Lock()


class Api:
    """What the endpoints need, made once per process. Without a database, or with bad settings, it only refuses."""

    def __init__(self, settings: Settings | None, problem: str | None = None, pool_size: int = 5,
                 jwks_fetch: Callable[[str], bytes] = jwks.fetch):
        self.problem = problem or (None if settings and settings.database_url else "database")
        self.dev = self.verifier = self._db = None
        if not settings or self.problem:
            return
        self._db = Database(settings.database_url, pool_size=pool_size)
        if settings.dev_auth:
            self.dev = DevSignIn(settings.jwt_audience)
            self.verifier = self.dev.verifier
            log.warning("Development sign-in is ON: anyone who can reach this service can sign in as anyone.")
        elif settings.jwt_issuer and (settings.jwt_secret or settings.jwks_url):
            keys = jwks.Jwks(settings.jwks_url, fetch=jwks_fetch) if settings.jwks_url else None
            self.verifier = Verifier(settings.jwt_issuer, settings.jwt_audience, settings.jwt_secret, keys)

    @classmethod
    def from_env(cls) -> Api:
        try:
            return cls(Settings.load())
        except SettingsError as e:  # names a variable, never a value
            log.error("/api/v1 is off: %s", e)
            return cls(None, "settings")

    @property
    def db(self) -> Database:
        if self._db is None:
            raise not_configured(self.problem or "database")
        return self._db

    def close(self) -> None:
        if self._db is not None:
            self._db.close()


def get_api(request: Request) -> Api:
    st = request.app.state
    with _once:
        if getattr(st, "api_v1", None) is None:
            st.api_v1 = Api.from_env()
        return st.api_v1


def current_user(request: Request, api: Api = Depends(get_api)) -> Principal:
    """The caller, from exactly one `Authorization: Bearer` header. Nothing else in a request says who it is for."""
    api.db  # not configured comes first
    if api.verifier is None:
        raise not_configured("auth")
    given = request.headers.getlist("authorization")
    if not any(given):
        raise unauthenticated("missing")
    scheme, _, token = given[0].partition(" ")
    if len(given) != 1 or scheme.lower() != "bearer":
        raise unauthenticated("invalid")
    try:
        return api.verifier.verify(token)
    except TokenError as e:
        raise unauthenticated(e.reason) from None
    except jwks.JwksUnavailable:
        raise ApiError("auth_unavailable", "The sign-in service's keys cannot be fetched; retry shortly.") from None


# --- bodies: exact fields, exact types ---------------------------------------------------------------
JOINERS = "\u200c\u200d"  # part of correct spelling in several Indian scripts


def _plain(v: str) -> str:
    v = v.strip()
    if not v or len(v) > 100 or any(unicodedata.category(c)[0] == "C" and c not in JOINERS for c in v) or any(unicodedata.category(c) in ("Zl", "Zp") for c in v):
        raise ValueError("1 to 100 characters, without control characters")
    return v


def _whole(v: Any) -> Any:
    return int(v) if type(v) is float and v == v and abs(v) < 2**31 and v == int(v) else v  # JSON numbers arrive as floats


def _rate(v: Any) -> float:
    if type(v) not in (int, float) or v not in SPEECH_RATES:
        raise ValueError("0.75, 1, 1.25 or 1.5")
    return float(v)


class _Patch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    base_version: Annotated[int, BeforeValidator(_whole), Field(ge=1, le=2**31 - 1)]

    @model_validator(mode="after")
    def _something(self) -> _Patch:
        if not self.changes():
            raise ValueError("nothing to change")
        return self

    def changes(self) -> dict[str, Any]:
        return {k: getattr(self, k) for k in self.model_fields_set if k != "base_version"}


class UserPatch(_Patch):
    display_name: Annotated[str, AfterValidator(_plain)] | None = None


Language = Literal["en", "ta", "hi", "te", "ml", "kn"]


class PreferencesPatch(_Patch):  # the defaults are never used: only the fields that were sent are written
    appearance: Literal["light", "dark", "system"] = "light"
    density: Literal["comfortable", "compact"] = "comfortable"
    high_contrast: bool = False
    reduced_motion: bool = False
    larger_text: bool = False
    spoken_feedback: bool = False
    speech_rate: Annotated[Any, BeforeValidator(_rate)] = 1
    input_language: Language = "en"
    output_language: Language = "en"
    interface_language: Language = "en"
    semantic_lock: bool = True
    knowledge_graph_visible: bool = True


class SignIn(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    email: str = Field(max_length=320)


def read[M: BaseModel](model: type[M], data: Any) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as e:  # the service's own handler reports where and why, never the value
        raise RequestValidationError([{**x, "loc": ("body", *x["loc"])} for x in e.errors(include_input=False, include_context=False, include_url=False)]) from None


# --- endpoints ---------------------------------------------------------------------------------------
Who = Annotated[Principal, Depends(current_user)]
The = Annotated[Api, Depends(get_api)]
Body = Annotated[Any, Depends(body)]


@router.get("/me")
def get_me(api: The, who: Who) -> Json:
    with api.db.user_session(who.user_id) as s:
        return Json(accounts.get_user(s, who))


@router.patch("/me")
def patch_me(api: The, who: Who, data: Body) -> Json:
    p = read(UserPatch, data)
    with api.db.user_session(who.user_id) as s:
        return Json(accounts.change_user(s, who, p.base_version, p.changes()))


@router.get("/me/preferences")
def get_preferences(api: The, who: Who) -> Json:
    with api.db.user_session(who.user_id) as s:
        return Json(accounts.get_preferences(s, who))


@router.patch("/me/preferences")
def patch_preferences(api: The, who: Who, data: Body) -> Json:
    p = read(PreferencesPatch, data)
    with api.db.user_session(who.user_id) as s:
        return Json(accounts.change_preferences(s, who, p.base_version, p.changes()))


@router.post("/auth/dev/sign-in")
def dev_sign_in(api: The, data: Body) -> Json:
    if api.problem == "settings":
        raise not_configured("settings")
    if api.dev is None:
        raise ApiError("not_found", "Not found.")
    try:
        return Json(api.dev.issue(read(SignIn, data).email))
    except ValueError:
        raise RequestValidationError([{"loc": ("body", "email"), "msg": "not an email address", "type": "value_error"}]) from None


@router.get("/ready")
def ready(api: The) -> Json:
    """Whether calls would work, in words. Says nothing about what or where."""
    checks = {"database": "unreachable", "role": "unknown", "migrations": "unknown", "row_security": "unknown",
              "auth": "ok" if api.verifier else "not configured"}
    db = api.db
    try:
        with db.engine.connect() as c:
            checks["database"] = checks["role"] = "ok"
            raw: psycopg.Connection = c.connection.driver_connection
            c.execute(text("set local statement_timeout = 5000"))
            c.execute(text("set local search_path = pg_catalog"))
            if c.execute(text("select to_regclass('scribe.alembic_version') is not null and has_schema_privilege('scribe', 'USAGE')")).scalar():
                found = c.execute(text("select version_num from scribe.alembic_version")).scalars().all()
                checks["migrations"] = "ok" if found == [migrate.head()] else "behind or ahead"
                checks["row_security"] = "ok" if not rls.gaps(raw) else "incomplete"
            else:
                checks["migrations"] = "not applied"
    except UnsafeRole:
        checks["database"], checks["role"] = "ok", "unsafe"
    except (exc.SQLAlchemyError, psycopg.Error) as e:
        log.warning("readiness: %s", type(e).__name__)
    if set(checks.values()) != {"ok"}:
        raise ApiError("not_ready", "Accounts are not ready on this server.", checks=checks)
    return Json({"status": "ready", "checks": checks})
