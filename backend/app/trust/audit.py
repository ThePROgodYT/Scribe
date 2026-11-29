"""The server's record of a sitting: chains, heads and a signed digest. Pure functions.

A record holds exactly what `buildBundle` in web/src/core/exam/bundle.ts needs (session log, transcripts, ops),
so a client can rebuild the answer script from it and verify it independently.
"""
from __future__ import annotations

from typing import Any

from .canonical import H, canonical
from .chain import head_of, ledger_fault, op_log_fault, session_log_fault
from .citations import ESTABLISHED, NOT_ESTABLISHED
from .errors import Refusal
from .keys import AUDIT, Signer, b64url, unb64url
from .ops import replay

FORMAT = "scribe-server-record@1"
RECEIPT = "scribe-sign-off-receipt@1"
NOTICE = ("The signature shows that the SCRIBE server holding this key made this record and that it was not changed since. "
          "It does not show that the ledger holds what was really said, or that the content follows from it: the server "
          "cannot recompile the answer. Examiner names are as typed by someone holding the examiner's authority.")


def question_heads(qid: str, ledger: list[dict[str, Any]], ops: list[dict[str, Any]]) -> dict[str, Any]:
    return {"id": qid, "ledgerCount": len(ledger), "ledgerHead": head_of(ledger), "opCount": len(ops), "opHead": head_of(ops)}


def document_problems(name: str, mode: str, ledger: list[dict[str, Any]], ops: list[dict[str, Any]]) -> list[str]:
    out = []
    fault = ledger_fault(ledger)
    if fault:
        out.append(f"{name}: the Layer A ledger does not verify ({fault}).")
    fault = op_log_fault(ops)
    if fault:
        out.append(f"{name}: the op log does not verify ({fault}).")
    if mode != "practice":
        for o in ops:
            if o.get("transform") not in ("T0", "T1") or o.get("actor") not in ("student", "system"):
                out.append(f"{name}: op {o.get('seq')} is of a kind an exam never allows.")
    try:
        replay(ops)
    except (Refusal, KeyError, TypeError):
        out.append(f"{name}: the op log cannot be replayed.")
    return out


def record_problems(rec: dict[str, Any]) -> list[str]:
    """Everything that can be recomputed from the record alone."""
    out: list[str] = []
    log = rec["session"]
    fault = session_log_fault(log)
    if fault:
        out.append(f"The session log does not verify: {fault}.")
    for q in rec["questions"]:
        out += document_problems(f"Question {q['number']}", rec["mode"], q["transcript"], q["ops"])
    starts = [e for e in log if e["kind"] == "start"]
    if len(starts) != 1 or canonical(starts[0]["data"]["paper"]) != canonical(rec["paper"]):
        out.append("The paper is not the one the exam was started with.")
    elif starts[0]["data"]["paper"]["mode"] != rec["mode"] or rec["mode"] not in ("scribe", "assessment"):
        out.append("The mode is not the mode of the paper.")
    if [q["id"] for q in rec["questions"]] != [q["id"] for q in rec["paper"]["questions"]]:
        out.append("The questions are not the questions on the paper.")
    if rec["state"] in ("submitted", "signed_off") and sum(e["kind"] == "submit" for e in log) != 1:
        out.append("The session log does not have exactly one submission.")
    heads = [question_heads(q["id"], q["transcript"], q["ops"]) for q in rec["questions"]]
    for e in log:
        if e["kind"] in ("submit", "sign_off"):
            if canonical(e["data"]["heads"]) != canonical(heads):
                out.append(f"The answers are not the ones recorded at {e['kind'].replace('_', '-')}.")
            if e["kind"] == "submit" and e["actor"] != "candidate":
                out.append("The submission was not made by the candidate.")
    return out


def signed(signer: Signer, record: dict[str, Any]) -> dict[str, Any]:
    digest = H(record)
    return {"record": record, "digest": digest, "kid": signer.kid, "signature": b64url(signer.sign(AUDIT, digest.encode()))}


def make_record(**parts: Any) -> dict[str, Any]:
    return {"format": FORMAT, "notice": NOTICE, "established": list(ESTABLISHED), "notEstablished": list(NOT_ESTABLISHED), **parts}


def verify_signed(envelope: Any, public_key: bytes) -> list[str]:
    """Check an exported record with nothing but the file and a public key obtained elsewhere."""
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    try:
        rec, digest = envelope["record"], envelope["digest"]
        if H(rec) != digest:
            return ["The digest does not match the record."]
        Ed25519PublicKey.from_public_bytes(public_key).verify(unb64url(envelope["signature"]), AUDIT + digest.encode())
        if rec.get("format") == RECEIPT:
            return []
        if rec.get("format") != FORMAT:
            return ["This is not a SCRIBE server record."]
        return record_problems(rec)
    except InvalidSignature:
        return ["The signature is not valid."]
    except (KeyError, TypeError, ValueError, AttributeError, IndexError):
        return ["The record cannot be read."]
