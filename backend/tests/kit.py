"""Helpers for the trust-layer tests: a service on a temporary database with a fake clock."""
from __future__ import annotations

import itertools
import json

from fastapi.testclient import TestClient

from app.main import app
from app.trust.keys import Signer
from app.trust.repo import SqliteRepository
from app.trust.service import Service
from app.trust.verify import Verifier

SECRET = "correct horse battery staple"
BY = {"by": "Ms Rao"}
_keys = itertools.count(1)
VERIFIER = Verifier()  # workers start only when a test checks something


class FakeClock:
    def __init__(self):
        self.m, self.w = 5000, 1_800_000_000_000

    def mono(self):
        return self.m

    def wall(self):
        return self.w

    def forward(self, ms: int):
        self.m += ms
        self.w += ms


class Kit:
    def __init__(self, path, *, secret: str | None = SECRET, seed: bytes | None = b"k" * 32):
        self.path = path / "scribe.db"
        self.clock = FakeClock()
        self.signer = Signer(seed) if seed else None
        self.repo = SqliteRepository(self.path)
        self.svc = Service(self.repo, signer=self.signer, examiner_secret=secret, clock=self.clock, boot="test", verifier=VERIFIER)
        self.http = TestClient(app, raise_server_exceptions=False)
        app.state.trust = self.svc

    # ------------------------------------------------------------ requests
    def req(self, method, path, body=None, token=None, secret=None, dockey=None, idem=None, headers=None):
        h = dict(headers or {})
        for k, v in (("X-Scribe-Policy", token), ("X-Scribe-Examiner", secret), ("X-Scribe-Document-Key", dockey), ("Idempotency-Key", idem)):
            if v is not None:
                h[k] = v
        if body is None:
            return self.http.request(method, f"/v1{path}", headers=h)
        return self.http.request(method, f"/v1{path}", content=json.dumps(body), headers={"Content-Type": "application/json", **h})

    def post(self, path, body=None, **kw):
        return self.req("POST", path, {} if body is None else body, **kw)

    def get(self, path, **kw):
        return self.req("GET", path, **kw)

    # ------------------------------------------------------------ shortcuts
    def session(self, mode="scribe", **over):
        body = {"title": "Class 12 Maths", "mode": mode, "baseMinutes": 60, "candidate": "cand-7",
                "questions": [{"text": "Write y as a square.", "module": "maths", "marks": 2}, {"text": "பசுமைப் புரட்சி", "module": "writing"}], **over}
        r = self.post("/exam-sessions", body, secret=SECRET)
        assert r.status_code == 201, r.text
        return r.json()

    def live(self, **over):
        """A started sitting: (session view, examiner token, candidate token)."""
        s = self.session(**over)
        ex, sid = s["examiner_token"], s["id"]
        for q in s["questions"]:
            assert self.post(f"/exam-sessions/{sid}/questions/{q['id']}:approve", BY, token=ex).status_code == 200
        assert self.post(f"/exam-sessions/{sid}:start", BY, token=ex).status_code == 200
        return s, ex, self.candidate(sid)

    def candidate(self, sid):
        r = self.post(f"/exam-sessions/{sid}/tokens", {"role": "candidate"}, secret=SECRET)
        assert r.status_code == 201, r.text
        return r.json()["token"]

    def say(self, doc, text="x squared plus one", seq=None, **kw):
        return self.post(f"/documents/{doc}/utterances", {"text": text, "client_seq": seq or next(_keys)}, **kw)

    def ops(self, doc, ops, base, idem=None, **kw):
        return self.post(f"/documents/{doc}/ops", {"base_seq": base, "ops": ops}, idem=idem or f"k{next(_keys)}", **kw)

    def practice(self):
        r = self.post("/documents", {"mode": "practice"})
        assert r.status_code == 201, r.text
        return r.json()["id"], r.json()["document_key"]

    def submit(self, sid, token):
        assert self.post(f"/exam-sessions/{sid}:submit", {"step": "request"}, token=token).status_code == 200
        r = self.post(f"/exam-sessions/{sid}:submit", {"step": "confirm"}, token=token)
        assert r.status_code == 200, r.text
        return r


def node(id="n_a", **over):
    return {"id": id, "type": "prose.paragraph", "parent": None, "order": "a000001", "spoken_names": ["paragraph 1"], "payload": {"text": "x"},
            "claims": [], "derived_from": [], "source": {"utterances": [{"id": 1, "span": [0, 1]}], "transform": "T0"},
            "validation": {"status": "unchecked", "checks": []}, "confidence": {"parse": 1}, "version": 1, **over}


def insert(id="n_a", transform="T0", actor="student", **over):
    n = node(id, **over)
    return {"kind": "insert", "target": id, "node": n, "transform": transform, "actor": actor}


def refused(r, status, code, reason=None):
    assert r.status_code == status, r.text
    assert r.headers["content-type"] == "application/problem+json"
    b = r.json()
    assert b["code"] == code and b["status"] == status and {"type", "title", "detail"} <= b.keys()
    if reason is not None:
        assert b.get("reason") == reason, b
    return b
