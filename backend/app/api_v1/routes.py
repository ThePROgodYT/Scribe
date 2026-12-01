"""The /api/v1 endpoints of accounts, and what all endpoints need: who is calling, strict bodies. What they do is in accounts.py."""
from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from typing import Annotated, Any, Literal

import psycopg
from fastapi import APIRouter, Depends, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import exc, text

from ..trust.api import Json, body
from . import accounts, ai, jwks, migrate, rls
from .compiler import Compiler, unavailable
from .db import Database, UnsafeRole
from .devauth import DevSignIn
from .errors import ApiError, not_configured, unauthenticated
from .limits import Limiter
from .models import SPEECH_RATES
from .payloads import _whole, one_line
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
                 jwks_fetch: Callable[[str], bytes] = jwks.fetch, provider: ai.Provider | None = None, compiler: Compiler | None = None, renderer: Compiler | None = None,
                 limiter: Limiter | None = None, exam_kit: Any = None, exam_compiler: Compiler | None = None):
        """provider, compiler and renderer: only tests pass their own. No setting can choose another provider than the real one. limiter: none is
        for tests only; from_env, which the service uses, always has one."""
        self.problem = problem or (None if settings and settings.database_url else "database")
        self.dev = self.verifier = self._db = self._compiler_db = self._eraser_db = self._exam_db = None
        self.exam_kit = exam_kit  # the clock and the key of exams (exam_routes.Kit)
        self.exam_compiler = exam_compiler or Compiler(bundle="exam", max_input=8 * 1024 * 1024, max_output=12 * 1024 * 1024)
        self.limiter = limiter
        self.renderer = renderer or Compiler(bundle="render", max_input=8 * 1024 * 1024, max_output=20 * 1024 * 1024)
        self.compiler = compiler or Compiler()
        self.provider = provider or (ai.Claude(settings.ai_key) if settings and settings.ai_key else None)
        if not settings or self.problem:
            return
        self._db = Database(settings.database_url, pool_size=pool_size)
        if settings.compiler_url:
            self._compiler_db = Database(settings.compiler_url, pool_size=max(2, pool_size // 2), role=rls.COMPILER)
        if settings.eraser_url:
            self._eraser_db = Database(settings.eraser_url, pool_size=1, statement_timeout_ms=60_000, role=rls.ERASER)
        if settings.exam_url:
            self._exam_db = Database(settings.exam_url, pool_size=pool_size, role=rls.EXAM)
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
            return cls(Settings.load(), limiter=Limiter())
        except SettingsError as e:  # names a variable, never a value
            log.error("/api/v1 is off: %s", e)
            return cls(None, "settings", limiter=Limiter())

    @property
    def db(self) -> Database:
        if self._db is None:
            raise not_configured(self.problem or "database")
        return self._db

    @property
    def compiler_db(self) -> Database:
        self.db  # not configured at all comes first
        if self._compiler_db is None:
            raise unavailable("not_configured")
        return self._compiler_db

    def compiler_problem(self) -> str | None:
        return "not_configured" if self._compiler_db is None else self.compiler.problem()

    @property
    def eraser_db(self) -> Database:
        self.db
        if self._eraser_db is None:
            raise ApiError("erasing_unavailable", "An account cannot be closed and erased on this server. Nothing was changed.", reason="not_configured")
        return self._eraser_db

    @property
    def exam_db(self) -> Database:
        self.db
        if self._exam_db is None:
            raise ApiError("exams_unavailable", "Exams are not configured on this server.", reason="not_configured")
        return self._exam_db

    def exam_problem(self) -> str | None:
        return "not_configured" if self._exam_db is None else None

    def close(self) -> None:
        self.exam_compiler.close()
        self.compiler.close()
        self.renderer.close()
        for d in (self._db, self._compiler_db, self._eraser_db, self._exam_db):
            if d is not None:
                d.close()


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
    display_name: Annotated[str, one_line(100)] | None = None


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


def rate(request: Request, api: The, who: Who) -> None:
    """Too many calls of one kind by one user, or from one address: 429. Reading is not counted, but for what is made anew each time."""
    if api.limiter:
        api.limiter.check(request.method, request.scope["route"].path, str(who.user_id), request.client and request.client.host)


def rate_of_sign_in(request: Request, api: The) -> None:
    if api.limiter:
        api.limiter.check("POST", request.scope["route"].path, None, request.client and request.client.host)


@router.get("/me")
def get_me(api: The, who: Who) -> Json:
    with api.db.user_session(who.user_id, in_exam=True) as s:  # also in an exam: settings may be needed there
        return Json(accounts.get_user(s, who))


@router.patch("/me", dependencies=[Depends(rate)])
def patch_me(api: The, who: Who, data: Body) -> Json:
    p = read(UserPatch, data)
    with api.db.user_session(who.user_id, in_exam=True) as s:  # also in an exam: settings may be needed there
        return Json(accounts.change_user(s, who, p.base_version, p.changes()))


@router.get("/me/preferences")
def get_preferences(api: The, who: Who) -> Json:
    with api.db.user_session(who.user_id, in_exam=True) as s:  # also in an exam: settings may be needed there
        return Json(accounts.get_preferences(s, who))


@router.patch("/me/preferences", dependencies=[Depends(rate)])
def patch_preferences(api: The, who: Who, data: Body) -> Json:
    p = read(PreferencesPatch, data)
    with api.db.user_session(who.user_id, in_exam=True) as s:  # also in an exam: settings may be needed there
        return Json(accounts.change_preferences(s, who, p.base_version, p.changes()))


@router.post("/auth/dev/sign-in", dependencies=[Depends(rate_of_sign_in)])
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
