"""The signed-in user and their preferences. Every query also runs under row security; none of them relies on that alone."""
from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import InvalidRequestError
from sqlalchemy.orm import Session

from .errors import ApiError
from .models import User, UserPreferences
from .tokens import Principal

PREFERENCES = [c.key for c in UserPreferences.__table__.columns if c.key not in ("user_id", "created_at", "updated_at", "version")]


def _user(s: Session, user_id: UUID) -> User:
    """The row of this user, made on the first call. Two first calls at once: one inserts, the other waits for it."""
    mine = select(User).where(User.id == user_id)
    u = s.scalar(mine)
    if u is None:
        s.execute(insert(User).values(id=user_id).on_conflict_do_nothing(index_elements=["id"]))
        u = s.scalar(mine)
        if u is None:  # it exists and is hidden: a closed account is never made again
            raise ApiError("account_closed", "This account was closed.")
        s.execute(insert(UserPreferences).values(user_id=user_id).on_conflict_do_nothing(index_elements=["user_id"]))
    return u


def _preferences(s: Session, user_id: UUID) -> UserPreferences:
    _user(s, user_id)
    p = s.scalars(select(UserPreferences).where(UserPreferences.user_id == user_id)).one_or_none()
    if p is None:  # closed between the two
        raise ApiError("account_closed", "This account was closed.")
    return p


def _time(t: datetime) -> str:
    return t.astimezone(UTC).isoformat()  # whatever the time zone of the database


def _user_out(u: User, who: Principal) -> dict[str, Any]:
    return {"id": str(u.id), "email": who.email, "display_name": u.display_name, "version": u.version,
            "created_at": _time(u.created_at), "updated_at": _time(u.updated_at)}


def _preferences_out(p: UserPreferences) -> dict[str, Any]:
    return {**{k: getattr(p, k) for k in PREFERENCES}, "speech_rate": float(p.speech_rate), "version": p.version,
            "updated_at": _time(p.updated_at)}


def _change(s: Session, row: User | UserPreferences, mine: Any, base: int, changes: dict[str, Any]) -> None:
    model = type(row)
    done = s.execute(update(model).where(mine, model.version == base).values(**changes).execution_options(synchronize_session=False))
    try:
        s.refresh(row)
    except InvalidRequestError:  # it is gone: the account was closed meanwhile
        raise ApiError("account_closed", "This account was closed.") from None
    if done.rowcount != 1:
        raise ApiError("stale_base", "This was changed elsewhere. Read it again and repeat the change.", head_version=row.version)


def get_user(s: Session, who: Principal) -> dict[str, Any]:
    return _user_out(_user(s, who.user_id), who)


def get_preferences(s: Session, who: Principal) -> dict[str, Any]:
    return _preferences_out(_preferences(s, who.user_id))


def change_user(s: Session, who: Principal, base: int, changes: dict[str, Any]) -> dict[str, Any]:
    u = _user(s, who.user_id)
    _change(s, u, User.id == who.user_id, base, changes)
    return _user_out(u, who)


def change_preferences(s: Session, who: Principal, base: int, changes: dict[str, Any]) -> dict[str, Any]:
    p = _preferences(s, who.user_id)
    _change(s, p, UserPreferences.user_id == who.user_id, base, changes)
    return _preferences_out(p)
