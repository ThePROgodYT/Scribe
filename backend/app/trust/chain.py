"""Hash chains: Layer A ledger, op log, session log. Ports of ledger.ts, store.ts and exam/log.ts."""
from __future__ import annotations

from typing import Any

from .canonical import GENESIS, canonical, sha256_hex, stringify_ordered

LEDGER_KEYS = ("seq", "ts", "layer", "source", "kind", "text", "prevHash", "hash")


def ledger_hash(prev: str, e: dict[str, Any]) -> str:
    return sha256_hex(prev + stringify_ordered([(k, e.get(k)) for k in LEDGER_KEYS[:6]]))


def make_entry(prev: str, seq: int, ts: float, layer: str, source: str, kind: str, text: str) -> dict[str, Any]:
    body = {"seq": seq, "ts": ts, "layer": layer, "source": source, "kind": kind, "text": text}
    return {**body, "prevHash": prev, "hash": ledger_hash(prev, body)}


def _numbered(record: dict[str, Any], i: int) -> bool:
    return type(record.get("seq")) in (int, float) and record["seq"] == i


def ledger_fault(entries: list[dict[str, Any]], head: str | None = None) -> str | None:
    prev = GENESIS
    for i, e in enumerate(entries, 1):
        extra = next((k for k in e if k not in LEDGER_KEYS), None)
        if extra is not None:
            return f'entry {i} has an unknown field "{extra}"'
        if not _numbered(e, i):
            return f"entry {i} is numbered {canonical(e.get('seq'))}"
        if e.get("prevHash") != prev:
            return f"entry {i} does not follow the entry before it"
        if ledger_hash(prev, e) != e.get("hash"):
            return f"entry {i} was altered"
        prev = e["hash"]
    return "it does not end at the recorded head" if head is not None and head != prev else None


def body_hash(record: dict[str, Any]) -> str:
    """Ops and session entries: every field except `hash` (so prevHash is covered too)."""
    return sha256_hex(canonical({k: v for k, v in record.items() if k != "hash"}))


def seal(record: dict[str, Any]) -> dict[str, Any]:
    return {**record, "hash": body_hash(record)}


def _chain_fault(records: list[dict[str, Any]], word: str, head: str | None) -> str | None:
    prev = GENESIS
    for i, r in enumerate(records, 1):
        if not _numbered(r, i):
            return f"{word} {i} is numbered {canonical(r.get('seq'))}"
        if r.get("prevHash") != prev:
            return f"{word} {i} does not follow the {word} before it"
        if body_hash(r) != r.get("hash"):
            return f"{word} {i} was altered"
        prev = r["hash"]
    return "it does not end at the recorded head" if head is not None and head != prev else None


def op_log_fault(ops: list[dict[str, Any]], head: str | None = None) -> str | None:
    return _chain_fault(ops, "op", head)


def session_log_fault(entries: list[dict[str, Any]], head: str | None = None) -> str | None:
    return _chain_fault(entries, "entry", head)


def head_of(records: list[dict[str, Any]]) -> str:
    return records[-1]["hash"] if records else GENESIS
