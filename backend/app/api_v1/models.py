"""Tables of /api/v1. The migrations are the truth (a test compares them); M13 adds its tables from the same mixins.

Conventions: UUID keys; created_at, updated_at and version are set by a trigger (scribe.touch_row), never by the app;
soft delete is a deleted_at time; every table belongs to one user and is made with rls.owned_table.
"""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, MetaData, Numeric, Text, Uuid, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

SCHEMA = "scribe"
LANGUAGES = ("en", "ta", "hi", "te", "ml", "kn")
SPEECH_RATES = (0.75, 1, 1.25, 1.5)


class Base(DeclarativeBase):
    metadata = MetaData(schema=SCHEMA, naming_convention={"pk": "%(table_name)s_pkey", "ck": "%(table_name)s_%(constraint_name)s_check",
                                                          "fk": "%(table_name)s_%(column_0_name)s_fkey"})


class UuidKey:
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, server_default=text("gen_random_uuid()"))


class Versioned:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    version: Mapped[int] = mapped_column(Integer, server_default=text("1"))


class SoftDelete:
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class User(Versioned, SoftDelete, Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("char_length(display_name) between 1 and 100", name="display_name"),)
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)  # the subject of the sign-in service: never made here
    display_name: Mapped[str | None] = mapped_column(Text)


def _one_of(column: str, values: tuple) -> CheckConstraint:
    return CheckConstraint(f"{column} in ({', '.join(repr(v) for v in values)})", name=column)


class UserPreferences(Versioned, Base):
    __tablename__ = "user_preferences"
    __table_args__ = (_one_of("appearance", ("light", "dark", "system")), _one_of("density", ("comfortable", "compact")), _one_of("speech_rate", SPEECH_RATES),
                      *(_one_of(c, LANGUAGES) for c in ("input_language", "output_language", "interface_language")))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("scribe.users.id", ondelete="CASCADE"), primary_key=True)
    appearance: Mapped[str] = mapped_column(Text, server_default="light")
    density: Mapped[str] = mapped_column(Text, server_default="comfortable")
    high_contrast: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    reduced_motion: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    larger_text: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    spoken_feedback: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    speech_rate: Mapped[Decimal] = mapped_column(Numeric(3, 2), server_default=text("1"))
    input_language: Mapped[str] = mapped_column(Text, server_default="en")
    output_language: Mapped[str] = mapped_column(Text, server_default="en")
    interface_language: Mapped[str] = mapped_column(Text, server_default="en")
    semantic_lock: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    knowledge_graph_visible: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
