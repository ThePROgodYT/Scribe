"""Mode capability profiles and the op validator: the same table as web/src/core/air/policy.ts.

fixtures/parity/policy.json is generated from the TypeScript and checked here, so the two cannot drift.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from .errors import Refusal

MODES = ("practice", "scribe", "assessment")
EXAM_MODES = ("scribe", "assessment")
TRANSFORMS = ("T0", "T1", "T2", "T3", "T4")
ACTORS = ("student", "system", "ai_proposal", "examiner")
KINDS = ("insert", "delete", "replace_subtree", "set_attr", "move")

_EXAM = ("dictation", "notation", "notation_checks", "notation_questions", "read_questions", "timer")
MATRIX: dict[str, tuple[str, ...]] = {
    "practice": (
        "dictation", "notation", "polish", "content_proposals", "notation_checks", "consistency_feedback",
        "content_questions", "notation_questions", "oral_defence", "tutoring", "translation",
        "knowledge_graph", "read_questions", "timer", "algebra_rewrite",
    ),
    "scribe": _EXAM,
    "assessment": _EXAM,
}
# 'auto_submit' is in no mode: SCRIBE never submits automatically.

EXAM_ALLOWED = ("T0", "T1")
EXAM_SETTABLE = ("source", "amber", "spoken_names", "lang")


def can(mode: str, cap: str) -> bool:
    return cap in MATRIX.get(mode, ())


def require_cap(mode: str, cap: str, what: str) -> None:
    if not can(mode, cap):
        raise Refusal("policy_forbidden", f"{what} is not available in {mode} mode.")


def validate_op(op: dict[str, Any], mode: str, grounded_in_ledger: Callable[[Any], bool]) -> None:
    """The first gate, on every op, whatever produced it. An unknown mode is treated as an exam mode."""
    if mode == "practice":
        return
    t = op.get("transform")
    if t in ("T3", "T4"):
        raise Refusal("policy_forbidden", f"{t} changes are never allowed in {mode} mode.")
    if t not in EXAM_ALLOWED:
        raise Refusal("policy_forbidden", f"Language polish (T2) is off in {mode} mode.")
    if op.get("actor") == "ai_proposal":
        raise Refusal("policy_forbidden", f"AI proposals are not allowed in {mode} mode.")
    if op.get("kind") == "set_attr" and (op.get("attr") or "") not in EXAM_SETTABLE:
        attr = op["attr"] if op.get("attr") is not None else "undefined"
        raise Refusal("ungrounded", f'"{attr}" cannot be set directly in {mode} mode (grounding check).')
    if op.get("kind") == "insert" and op.get("node") is not None:
        refs = op["node"]["source"]["utterances"]
        if not refs or not all(grounded_in_ledger(r.get("id")) for r in refs):
            raise Refusal("ungrounded", "Every output must map to the student’s own words (grounding check).")
