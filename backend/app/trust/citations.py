"""The part of the grounding check a server without the TypeScript compiler can do.

This is the structural half of `groundingFault` (web/src/core/air/grounding.ts): the cited ledger entries
exist, spans are inside them, labels and the envelope are legal. It is NOT the grounding check. The other
half, recompiling the node from the cited words and comparing every field, needs the subject modules, which
exist only in TypeScript. NOT_ESTABLISHED goes out with every exam write so nobody mistakes one for the other.
"""
from __future__ import annotations

import re
from typing import Any

from .canonical import js_number, utf16_len

ESTABLISHED = (
    "every cited Layer A entry exists in this document's ledger",
    "every cited span lies inside its entry",
    "transform labels, actors, settable attributes and the node envelope are allowed in this mode",
    "base_seq was the head when the ops were applied",
)
NOT_ESTABLISHED = (
    "that the content is what the cited words compile to (the compiler runs only in the client)",
    "that spoken names, role, confidence, amber and language records are the registered ones",
    "that the T0/T1 label is true: it is the client's claim",
    "that the ledger holds what was really spoken",
)

KEYS = {
    "id", "type", "parent", "order", "role", "spoken_names", "payload", "claims", "derived_from", "source",
    "validation", "confidence", "version", "amber", "original", "aiTouched", "lang",
}
_ID = re.compile(r"[a-z]_[a-z0-9]+")
_ORDER = re.compile(r"a[0-9]+")


def is_int(x: Any) -> bool:
    """Number.isInteger"""
    return (type(x) is int) or (type(x) is float and x.is_integer())


def truthy(x: Any) -> bool:
    """JavaScript's !!x (empty arrays and objects are truthy)."""
    return not (x is None or x is False or x == "" or (isinstance(x, (int, float)) and x == 0))


def _show(x: Any) -> str:
    return js_number(x) if type(x) in (int, float) else str(x)


def entry_at(ledger: list[dict[str, Any]], seq: Any) -> dict[str, Any] | None:
    return ledger[int(seq) - 1] if is_int(seq) and 1 <= seq <= len(ledger) else None


def citation_fault(node: dict[str, Any], ledger: list[dict[str, Any]]) -> str | None:
    source = node.get("source")
    refs = source.get("utterances") if isinstance(source, dict) else None
    if not isinstance(refs, list) or not refs:
        return "it cites no words"
    for r in refs:
        rid = r.get("id") if isinstance(r, dict) else None
        e = entry_at(ledger, rid)
        if e is None:
            return f"it cites Layer A #{_show(rid)}, which does not exist"
        span = r.get("span")
        a, b = (span + [None, None])[:2] if isinstance(span, list) else (None, None)
        if not is_int(a) or not is_int(b) or a < 0 or b <= a or b > utf16_len(e["text"]):
            return f"it cites a span outside Layer A #{_show(rid)}"
    if any(k not in ("utterances", "transform") for k in source):
        return "its source record has unknown fields"
    if source.get("transform") not in ("T0", "T1"):
        return f"its source is classed {source.get('transform')}"
    if truthy(node.get("aiTouched")):
        return "it is AI-touched"
    extra = next((k for k in node if k not in KEYS), None)
    if extra is not None:
        return f'it has an unknown field "{extra}"'
    parent = node.get("parent")
    if (not _ID.fullmatch(str(node.get("id"))) or (parent is not None and not _ID.fullmatch(str(parent)))
            or not _ORDER.fullmatch(str(node.get("order")))):
        return "its id, parent or order is malformed"
    if not isinstance(node.get("claims"), list) or node["claims"]:
        return "it carries claims outside its payload"
    derived = node.get("derived_from")
    if not isinstance(derived, list) or not all(isinstance(d, str) and _ID.fullmatch(d) for d in derived):
        return "its derived_from edges are malformed"
    return None
