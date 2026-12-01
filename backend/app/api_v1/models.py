"""Tables of /api/v1. The migrations are the truth (a test compares them, except for the CHECK constraints).

Conventions: UUID keys; created_at, updated_at and version are set by a trigger (scribe.touch_row), never by the app;
soft delete is a deleted_at time; every table belongs to one user and is made with rls.owned_table. From M13 on, keys
start with the owner (see migration 0002).
"""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, MetaData, Numeric, Text,
                        UniqueConstraint, Uuid, text)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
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


SUBJECTS = ("mathematics", "physics", "chemistry", "biology", "computer-science", "engineering", "music", "humanities", "geography")
STATUSES = ("draft", "ready", "needs-review")
KINDS = ("paragraph", "heading", "list", "equation", "diagram", "graph", "code", "music", "label")
# SQLSTATE of the triggers that hold a limit -> (which, how much). The numbers are in migrations 0002 and 0004; the tests run into them.
LIMITS = {"SCL01": ("documents", 500), "SCL02": ("words", 100), "SCL03": ("objects", 200), "SCL04": ("bytes", 524288),
          "SCL05": ("consents", 200), "SCL06": ("defence_sessions", 300), "SCL07": ("defence_answers", 5000), "SCL08": ("graph_nodes", 500),
          "SCL09": ("graph_edges", 2000), "SCL10": ("graph_evidence", 2000), "SCL11": ("exams", 500)}
MAX_VERSIONS, MAX_HISTORY_BYTES, MAX_WORDS_CHARACTERS = 100, 4194304, 200000


class OwnedKey:
    user_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, server_default=text("gen_random_uuid()"))


def _to(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(["user_id", column], [f"scribe.{table}.user_id", f"scribe.{table}.id"], ondelete="CASCADE")


def _child(unique: UniqueConstraint) -> tuple:
    return (ForeignKeyConstraint(["user_id", "document_id"], ["scribe.documents.user_id", "scribe.documents.id"], ondelete="CASCADE"), unique)


class Document(OwnedKey, Versioned, SoftDelete, Base):
    __tablename__ = "documents"
    __table_args__ = (ForeignKeyConstraint(["user_id"], ["scribe.users.id"], ondelete="CASCADE"),
                      Index("documents_created", "user_id", "created_at", "id"), Index("documents_updated", "user_id", "updated_at", "id"))
    title: Mapped[str] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(Text, server_default="en")
    status: Mapped[str] = mapped_column(Text, server_default="draft")
    favourite: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    mode: Mapped[str] = mapped_column(Text, server_default="practice")
    semantic_lock: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    words_read: Mapped[int] = mapped_column(Integer, server_default=text("0"))


class DocumentWords(OwnedKey, Versioned, Base):
    __tablename__ = "document_words"
    __table_args__ = _child(UniqueConstraint("user_id", "document_id", "seq", name="document_words_seq_key"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    seq: Mapped[int] = mapped_column(Integer)
    text: Mapped[str] = mapped_column(Text)
    units: Mapped[int] = mapped_column(Integer)
    language: Mapped[str] = mapped_column(Text, server_default="en")
    kind: Mapped[str] = mapped_column(Text, server_default="dictation")
    about: Mapped[str | None] = mapped_column(Text)
    given: Mapped[str] = mapped_column(Text, server_default="words")
    locked: Mapped[bool | None] = mapped_column(Boolean)


class Object(OwnedKey, Versioned, Base):
    __tablename__ = "objects"
    __table_args__ = _child(UniqueConstraint("user_id", "document_id", "position", name="objects_position_key", deferrable=True, initially="DEFERRED"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text, server_default="")
    description: Mapped[str] = mapped_column(Text, server_default="")
    payload: Mapped[dict] = mapped_column(JSONB)
    spoken_names: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    position: Mapped[int] = mapped_column(Integer)
    source: Mapped[list] = mapped_column(JSONB, server_default="[]")
    transform: Mapped[str | None] = mapped_column(Text)
    actor: Mapped[str] = mapped_column(Text, server_default="student")
    validation_state: Mapped[str] = mapped_column(Text, server_default="not-validated")
    verdict: Mapped[str] = mapped_column(Text, server_default="unchecked")
    checks: Mapped[list] = mapped_column(JSONB, server_default="[]")
    air: Mapped[dict | None] = mapped_column(JSONB)
    from_version: Mapped[UUID | None] = mapped_column(Uuid)
    from_object: Mapped[UUID | None] = mapped_column(Uuid)


class DocumentVersion(OwnedKey, Versioned, Base):
    __tablename__ = "versions"
    __table_args__ = _child(UniqueConstraint("user_id", "document_id", "number", name="versions_number_key"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    number: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(Text)
    object_id: Mapped[UUID | None] = mapped_column(Uuid)
    target: Mapped[int | None] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(Text)
    snapshot: Mapped[list] = mapped_column(JSONB)
    object_count: Mapped[int] = mapped_column(Integer)
    bytes: Mapped[int] = mapped_column(Integer)
    state: Mapped[int] = mapped_column(Integer)
    undo_to: Mapped[int | None] = mapped_column(Integer)
    redo: Mapped[list[int]] = mapped_column(ARRAY(Integer))
    words_used: Mapped[list[int]] = mapped_column(ARRAY(Integer), server_default="{}")


class Compilation(OwnedKey, Versioned, Base):
    __tablename__ = "compilations"
    __table_args__ = _child(UniqueConstraint("user_id", "document_id", name="compilations_document_id_key"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    state: Mapped[int] = mapped_column(Integer)
    words: Mapped[int] = mapped_column(Integer)
    engine: Mapped[str] = mapped_column(Text)
    result: Mapped[dict] = mapped_column(JSONB)


class Reading(OwnedKey, Versioned, Base):
    __tablename__ = "readings"
    __table_args__ = (ForeignKeyConstraint(["user_id", "document_id"], ["scribe.documents.user_id", "scribe.documents.id"], ondelete="CASCADE"),
                      Index("readings_document", "user_id", "document_id"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    object_key: Mapped[str] = mapped_column(Text)
    words: Mapped[str] = mapped_column(Text)
    candidates: Mapped[list] = mapped_column(JSONB)
    shown: Mapped[list] = mapped_column(JSONB)
    texts: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    model: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="held")


class IdempotencyKey(OwnedKey, Versioned, Base):
    __tablename__ = "idempotency_keys"
    __table_args__ = (ForeignKeyConstraint(["user_id"], ["scribe.users.id"], ondelete="CASCADE"), UniqueConstraint("user_id", "key", name="idempotency_keys_key_key"))
    key: Mapped[str] = mapped_column(Text)
    request_hash: Mapped[str] = mapped_column(Text)
    document_id: Mapped[UUID] = mapped_column(Uuid)
    object_id: Mapped[UUID | None] = mapped_column(Uuid)


class DefenceSession(OwnedKey, Versioned, Base):
    __tablename__ = "defence_sessions"
    __table_args__ = (_to("documents", "document_id"), Index("defence_sessions_document", "user_id", "document_id"))
    document_id: Mapped[UUID] = mapped_column(Uuid)
    document_version: Mapped[int] = mapped_column(Integer)
    subject: Mapped[str] = mapped_column(Text)
    engine: Mapped[str] = mapped_column(Text)
    questions: Mapped[list] = mapped_column(JSONB)
    left_out: Mapped[list] = mapped_column(JSONB)


class DefenceAnswer(OwnedKey, Versioned, Base):
    __tablename__ = "defence_answers"
    __table_args__ = (_to("defence_sessions", "session_id"), Index("defence_answers_session", "user_id", "session_id"))
    session_id: Mapped[UUID] = mapped_column(Uuid)
    question: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(Text)
    feedback: Mapped[dict] = mapped_column(JSONB)
    engine: Mapped[str] = mapped_column(Text)


class Consent(OwnedKey, Versioned, Base):
    __tablename__ = "consents"
    __table_args__ = (ForeignKeyConstraint(["user_id"], ["scribe.users.id"], ondelete="CASCADE"), UniqueConstraint("user_id", "what", "number", name="consents_number_key"))
    what: Mapped[str] = mapped_column(Text)
    number: Mapped[int] = mapped_column(Integer)
    granted: Mapped[bool] = mapped_column(Boolean)
    notice: Mapped[str] = mapped_column(Text)


class GraphNode(OwnedKey, Versioned, Base):
    __tablename__ = "graph_nodes"
    __table_args__ = (ForeignKeyConstraint(["user_id"], ["scribe.users.id"], ondelete="CASCADE"),)
    label: Mapped[str] = mapped_column(Text)
    subject: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, server_default="")


class GraphEdge(OwnedKey, Versioned, Base):
    __tablename__ = "graph_edges"
    __table_args__ = (_to("graph_nodes", "from_node"), _to("graph_nodes", "to_node"), _to("documents", "document_id"),
                      *(Index(f"graph_edges_{n}", "user_id", c) for n, c in (("from", "from_node"), ("to", "to_node"), ("document", "document_id"))))
    from_node: Mapped[UUID] = mapped_column(Uuid)
    to_node: Mapped[UUID] = mapped_column(Uuid)
    kind: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, server_default="")
    document_id: Mapped[UUID | None] = mapped_column(Uuid)
    object_id: Mapped[UUID | None] = mapped_column(Uuid)


class GraphEvidence(OwnedKey, Versioned, Base):
    __tablename__ = "graph_evidence"
    __table_args__ = (_to("graph_nodes", "node_id"), _to("documents", "document_id"), _to("defence_sessions", "session_id"), _to("defence_answers", "answer_id"),
                      *(Index(f"graph_evidence_{n}", "user_id", f"{n}_id") for n in ("node", "document", "session", "answer")))
    node_id: Mapped[UUID] = mapped_column(Uuid)
    document_id: Mapped[UUID] = mapped_column(Uuid)
    object_id: Mapped[UUID | None] = mapped_column(Uuid)
    session_id: Mapped[UUID | None] = mapped_column(Uuid)
    answer_id: Mapped[UUID | None] = mapped_column(Uuid)
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    words: Mapped[str] = mapped_column(Text)
    verdict: Mapped[str | None] = mapped_column(Text)


# --- exams (migration 0005): keys start with the examiner, who keeps them. No row of these goes with an account.

class Examiner(Versioned, Base):
    __tablename__ = "examiners"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("scribe.users.id"), primary_key=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Exam(Versioned, Base):
    __tablename__ = "exams"
    __table_args__ = (UniqueConstraint("examiner_id", "create_key", name="exams_create_key_key"), UniqueConstraint("examiner_id", "id", "candidate_id", name="exams_candidate_key"),
                      Index("exams_candidate", "candidate_id"))
    examiner_id: Mapped[UUID] = mapped_column(ForeignKey("scribe.users.id"), primary_key=True)
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, server_default=text("gen_random_uuid()"))
    candidate_id: Mapped[UUID | None] = mapped_column(ForeignKey("scribe.users.id"))
    mode: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(Text, server_default="draft")
    candidate_name: Mapped[str] = mapped_column(Text, server_default="")
    data: Mapped[dict] = mapped_column(JSONB)
    create_key: Mapped[str] = mapped_column(Text)
    request_hash: Mapped[str] = mapped_column(Text)
    ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


def _of_exam(table: str, *columns: str) -> ForeignKeyConstraint:
    mine = ["examiner_id", "exam_id", *columns]
    return ForeignKeyConstraint(mine, [f"scribe.exams.{c}" for c in ("examiner_id", "id", "candidate_id")[:len(mine)]], name=f"{table}_exam_fkey")


class OfExam:
    examiner_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    exam_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)


class OfAnswer(OfExam):
    candidate_id: Mapped[UUID] = mapped_column(Uuid)
    question_id: Mapped[str] = mapped_column(Text, primary_key=True)


class ExamInvite(OfExam, Base):
    __tablename__ = "exam_invites"
    __table_args__ = (_of_exam("exam_invites"), UniqueConstraint("code_hash", name="exam_invites_code_hash_key"))
    code_hash: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    used_by: Mapped[UUID | None] = mapped_column(Uuid)


class ExamLock(Base):
    __tablename__ = "exam_locks"
    __table_args__ = (_of_exam("exam_locks", "user_id"), Index("exam_locks_examiner", "examiner_id"))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("scribe.users.id"), primary_key=True)
    examiner_id: Mapped[UUID] = mapped_column(Uuid)
    exam_id: Mapped[UUID] = mapped_column(Uuid)
    until: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ExamLog(OfExam, Base):
    __tablename__ = "exam_log"
    __table_args__ = (_of_exam("exam_log"),)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    entry: Mapped[dict] = mapped_column(JSONB)
    prev_hash: Mapped[str] = mapped_column(Text)
    hash: Mapped[str] = mapped_column(Text)


class ExamWords(OfAnswer, Base):
    __tablename__ = "exam_words"
    __table_args__ = (_of_exam("exam_words", "candidate_id"),)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    ts: Mapped[int] = mapped_column(BigInteger)
    layer: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    worked: Mapped[bool] = mapped_column(Boolean)
    prev_hash: Mapped[str] = mapped_column(Text)
    hash: Mapped[str] = mapped_column(Text)


class ExamOp(OfAnswer, Base):
    __tablename__ = "exam_ops"
    __table_args__ = (_of_exam("exam_ops", "candidate_id"),)
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    op: Mapped[dict] = mapped_column(JSONB)
    prev_hash: Mapped[str] = mapped_column(Text)
    hash: Mapped[str] = mapped_column(Text)


class ExamAnswer(OfAnswer, Base):
    __tablename__ = "exam_answers"
    __table_args__ = (_of_exam("exam_answers", "candidate_id"),)
    words: Mapped[int] = mapped_column(Integer)
    ops: Mapped[int] = mapped_column(Integer)
    engine: Mapped[str] = mapped_column(Text)
    withheld: Mapped[list] = mapped_column(JSONB)
    shown: Mapped[dict] = mapped_column(JSONB)


class ExamToken(OfExam, Base):
    __tablename__ = "exam_tokens"
    __table_args__ = (_of_exam("exam_tokens"),)
    jti: Mapped[str] = mapped_column(Text, primary_key=True)
    role: Mapped[str] = mapped_column(Text)
    exp: Mapped[int] = mapped_column(BigInteger)
    issued: Mapped[int] = mapped_column(BigInteger)


class ExamRevocation(OfExam, Base):
    __tablename__ = "exam_revocations"
    __table_args__ = (ForeignKeyConstraint(["examiner_id", "exam_id", "jti"], [f"scribe.exam_tokens.{c}" for c in ("examiner_id", "exam_id", "jti")], name="exam_revocations_token_fkey"),)
    jti: Mapped[str] = mapped_column(Text, primary_key=True)
    reason: Mapped[str] = mapped_column(Text)
    ts: Mapped[int] = mapped_column(BigInteger)


class ExamRequest(OfExam, Base):
    __tablename__ = "exam_requests"
    __table_args__ = (_of_exam("exam_requests"),)
    user_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    scope: Mapped[str] = mapped_column(Text, primary_key=True)
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    request_hash: Mapped[str] = mapped_column(Text)
    response: Mapped[dict] = mapped_column(JSONB)
