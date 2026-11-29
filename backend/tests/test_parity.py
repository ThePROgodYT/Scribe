"""The Python ports against vectors generated from the TypeScript core (web/src/core/air/parity.test.ts)."""
from __future__ import annotations

import json
import struct
from pathlib import Path

import pytest

from app.trust import chain, citations, policy
from app.trust.canonical import (GENESIS, UNDEFINED, H, JsonError, canonical, dumps_ascii, js_number, loads,
                                 sha256_hex, utf16_len)
from app.trust.errors import Refusal
from app.trust.ops import apply_ops, fates, replay, stands_stack

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "parity"


def fixture(name: str) -> dict:
    return loads((FIX / f"{name}.json").read_bytes())


def untag(x):
    if isinstance(x, list):
        return [untag(v) for v in x]
    if isinstance(x, dict):
        if x.get("$undefined"):
            return UNDEFINED
        if "$f64" in x:
            return from_bits(x["$f64"])
        return {k: untag(v) for k, v in x.items()}
    return x


def from_bits(h: str) -> float:
    return struct.unpack(">d", bytes.fromhex(h))[0]


# --- canonical JSON ------------------------------------------------------------------------------

def test_numbers_match_javascript():
    v = fixture("canonical")["numbers"]
    assert len(v) > 500
    bad = [(n, js_number(from_bits(n["bits"]))) for n in v if js_number(from_bits(n["bits"])) != n["json"]]
    assert bad == []


def test_strings_match_javascript():
    v = fixture("canonical")["strings"]
    assert any("வணக்கம்" in s["in"] for s in v) and any("बराबर" in s["in"] for s in v)
    assert any("\ud83d" == s["in"] for s in v)
    for s in v:
        assert canonical(s["in"]) == s["json"]
        assert sha256_hex(s["in"]) == s["sha"]
        assert sha256_hex(s["json"]) == s["shaOfJson"]
        assert utf16_len(s["in"]) == s["utf16"]
        s["json"].encode("utf-8")  # always encodable


def test_values_match_javascript():
    for v in fixture("canonical")["values"]:
        x = untag(v["in"])
        assert canonical(x) == v["json"], v
        assert H(x) == v["sha"]
        assert canonical(loads(v["json"])) == v["json"]  # reading it back changes nothing


def test_number_literals_are_read_as_javascript_reads_them():
    for v in fixture("canonical")["literals"]:
        assert canonical(loads(v["text"])) == v["json"], v


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity", "1e400", "9" * 500, "{", '{"a":1,"a":2}',
                                 "[" * 300 + "]" * 300, "[" * 100_000, '"\x01"', b"\xff", ""])
def test_strict_json_reader_refuses(bad):
    with pytest.raises(JsonError) as e:
        loads(bad)
    assert len(str(e.value)) < 60  # says why, quotes nothing


def test_booleans_are_not_numbers_and_unknown_types_are_refused():
    assert canonical([True, 1, False, 0]) == "[true,1,false,0]"
    with pytest.raises(TypeError):
        canonical({"x": object()})


def test_ascii_dump_round_trips_lone_surrogates():
    x = {"t": "\ud83d வணக்கம் 😀  "}
    out = dumps_ascii(x)
    assert out.isascii() and json.loads(out) == x


# --- chains --------------------------------------------------------------------------------------

def test_ledger_chain_is_byte_identical():
    d = fixture("chains")
    prev = GENESIS
    for e in d["ledger"]:
        assert chain.make_entry(prev, e["seq"], e["ts"], e["layer"], e["source"], e["kind"], e["text"]) == e
        prev = e["hash"]
    assert chain.ledger_fault(d["ledger"], prev) is None
    for t in d["ledgerTampered"]:
        assert chain.ledger_fault(t["entries"]) == t["fault"]


def test_ledger_tampering_is_named():
    base = fixture("chains")["ledger"]
    for field, value in [("ts", 1), ("layer", "L4"), ("source", "x"), ("kind", "answer"), ("text", "x"),
                         ("hash", "0" * 64), ("seq", True), ("prevHash", "1" * 64)]:
        e = [dict(x) for x in base]
        i = 0 if field == "seq" else 1
        e[i][field] = value if field != "kind" else "other"
        assert chain.ledger_fault(e) is not None, field
    assert chain.ledger_fault(base[1:]) == "entry 1 is numbered 2"
    assert chain.ledger_fault(base[:-1], base[-1]["hash"]) == "it does not end at the recorded head"
    assert "unknown field" in chain.ledger_fault([{**base[0], "note": "x"}])


def test_op_chain_is_byte_identical():
    ops = fixture("chains")["ops"]
    assert chain.op_log_fault(ops, ops[-1]["hash"]) is None
    for o in ops:
        assert chain.body_hash(o) == o["hash"]
    for i, (k, v) in enumerate([("label", "x"), ("actor", "examiner"), ("transform", "T4"), ("ts", 5), ("after", 1), ("extra", None)]):
        e = [dict(x) for x in ops]
        e[i][k] = v
        assert chain.op_log_fault(e) == f"op {i + 1} was altered"


def test_applying_the_same_specs_rebuilds_the_same_ops():
    """before, inverse, numbering and hashes: all recomputed by the Python, not only re-hashed."""
    d = fixture("chains")
    out: list[dict] = []
    for g, specs in enumerate(d["groups"], 1):
        nodes = replay(out)
        out += apply_ops(nodes, specs, group=g, seq=len(out), prev=chain.head_of(out), ts=d["opTs"])
        assert canonical(nodes) == canonical(replay(out))
    assert len(out) == 7
    assert [canonical(o) for o in out] == [canonical(o) for o in d["ops"][:7]]
    got = sorted(replay(d["ops"]).values(), key=lambda n: n["order"])
    assert canonical([{k: v for k, v in n.items() if k != "validation"} for n in got]) == canonical(d["nodes"])


def test_undo_groups_are_recognised_like_the_typescript():
    d = fixture("chains")
    assert fates(d["ops"]) == d["fates"]
    assert stands_stack(d["ops"])[-1] == 4


# --- policy --------------------------------------------------------------------------------------

def test_capability_matrix():
    d = fixture("policy")
    assert tuple(d["examSettable"]) == policy.EXAM_SETTABLE
    assert set(d["matrix"]) == set(policy.MODES)
    for m, caps in d["matrix"].items():
        assert {c for c, ok in caps.items() if ok} == set(policy.MATRIX[m])
        for c, ok in caps.items():
            assert policy.can(m, c) is ok
    assert set().union(*policy.MATRIX.values()) <= set(d["capabilities"])
    assert not any(policy.can(m, "auto_submit") for m in (*policy.MODES, "unknown"))


def test_op_validator_cases():
    d = fixture("policy")
    assert len(d["cases"]) > 1000
    known = set(d["known"])
    for row in d["cases"]:
        mode, kind, transform, actor, extra, code, msg = json.loads(row)
        op = {"kind": kind, "target": "n_a", "transform": transform, "actor": actor}
        if kind == "insert":
            op["node"] = {"source": {"utterances": [{"id": i, "span": [0, 1]} for i in extra], "transform": transform}}
        elif kind == "set_attr" and extra is not None:
            op["attr"] = extra
        try:
            policy.validate_op(op, mode, lambda s: s in known)
            got = None
        except Refusal as e:
            got = (e.reason, e.detail)
        assert got == (None if code is None else (code, d["messages"][msg])), row


def test_unknown_mode_fails_closed():
    with pytest.raises(Refusal):
        policy.validate_op({"kind": "move", "transform": "T3", "actor": "student"}, "exam?", lambda _: True)


# --- citations -----------------------------------------------------------------------------------

@pytest.mark.parametrize("case", fixture("citations")["cases"], ids=lambda c: c["name"])
def test_citation_cases(case):
    assert citations.citation_fault(case["node"], fixture("citations")["ledger"]) == case["want"]


def test_nothing_calls_the_citation_check_full_grounding():
    assert any("compile" in s for s in citations.NOT_ESTABLISHED)
