"""The other direction of parity: a sitting run on this server is rebuilt and verified by the TypeScript.

fixtures/parity/server_record.json is made here (SCRIBE_UPDATE_FIXTURES=1) and checked by
web/src/core/exam/serverRecord.test.ts with buildBundle + verifyBundle.
"""
from __future__ import annotations

import itertools
import json
import os
import secrets
from pathlib import Path

from app.trust import audit
from app.trust.canonical import canonical

from .kit import BY, Kit, insert

PATH = Path(__file__).resolve().parents[2] / "fixtures" / "parity" / "server_record.json"


def test_server_record_fixture(tmp_path, monkeypatch):
    n = itertools.count(1)
    monkeypatch.setattr(secrets, "token_hex", lambda size=16: f"{next(n):0{size * 2}x}")
    kit = Kit(tmp_path)
    s, ex, cand = kit.live()
    sid, (d1, d2) = s["id"], [q["document_id"] for q in s["questions"]]
    kit.clock.forward(60_000)
    kit.say(d1, "x வர்க்கம் கூட்டல் ஒன்று 😀", seq=1, token=cand)
    kit.ops(d1, [insert(payload={"text": "x வர்க்கம்", "n": 0.1, "big": 1e21}, original={"text": "x வர்க்கம்", "n": 0.1, "big": 1e21})], 0, token=cand)
    kit.say(d1, "दूसरा", seq=2, token=cand, )
    assert kit.ops(d1, [{"kind": "replace_subtree", "target": "n_a", "after": {"text": "दूसरा"}, "transform": "T0", "actor": "student", "label": "change"},
                        {"kind": "set_attr", "target": "n_a", "attr": "source", "after": {"utterances": [{"id": 2, "span": [0, 5]}], "transform": "T0"},
                         "transform": "T0", "actor": "system", "label": "cite"}], 1, token=cand).status_code == 200
    assert kit.post(f"/documents/{d1}/undo", {"base_seq": 3, "count": 1}, token=cand, idem="u").json()["applied_seq"] == 5
    kit.ops(d1, [insert(transform="T4")], 5, token=cand)  # refused, and recorded
    kit.clock.forward(80 * 60_000)
    kit.say(d2, "too late", seq=1, token=cand)
    kit.submit(sid, cand)
    receipt = kit.post(f"/exam-sessions/{sid}:sign-off", BY, token=ex).json()["receipt"]
    env = kit.get(f"/exam-sessions/{sid}/bundle", token=ex).json()
    assert audit.verify_signed(env, kit.signer.public) == [] and audit.verify_signed(receipt, kit.signer.public) == []
    if os.environ.get("SCRIBE_UPDATE_FIXTURES"):
        PATH.write_text(json.dumps({"generatedBy": "backend/tests/test_server_record.py", "envelope": env, "receipt": receipt,
                                    "publicKey": kit.get("/keys").json()["public_key"]}, ensure_ascii=True, indent=1) + "\n", encoding="utf-8", newline="\n")
    want = json.loads(PATH.read_text(encoding="utf-8"))
    assert canonical(want["envelope"]) == canonical(env) and canonical(want["receipt"]) == canonical(receipt)
