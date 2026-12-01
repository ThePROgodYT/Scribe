"""Accounts that sit and run exams, over HTTP, for the tests of /api/v1/exams."""
from __future__ import annotations

from itertools import count
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from app.api_v1 import examiners
from app.api_v1.exams import NOTICE_VERSION
from app.main import app
from tests import pg
from tests.kit import FakeClock
from tests.tokens_kit import bearer

SEED = b"e" * 32
BY = {"by": "Ms Rao"}
_n = count(1)


class Person:
    def __init__(self):
        self.id = str(uuid4())
        self.c = TestClient(app, raise_server_exceptions=False)

    def at(self, verb: str, path: str, body: Any = None, key: str | None = "new", token: str | None = None, **headers: str):
        h = {**bearer(self.id), **headers}
        if verb == "POST" and key:
            h["Idempotency-Key"] = str(uuid4()) if key == "new" else key
        if token is not None:
            h["X-Scribe-Policy"] = token
        return self.c.request(verb, f"/api/v1{path}", headers=h, **({} if body is None else {"json": body}))

    def good(self, *a: Any, **kw: Any) -> Any:
        r = self.at(*a, **kw)
        assert r.status_code in (200, 201), r.text
        return r.json()


def examiner(db: pg.Db) -> Person:
    p = Person()
    p.good("GET", "/me")
    assert examiners.act(db.owner_url, "grant", p.id) == "an examiner"
    return p


QUESTIONS = [{"text": "Integrate x times e to the x.", "module": "maths", "marks": 5}, {"text": "Write about the Green Revolution.", "module": "writing"}]


class Exam:
    """One exam, with its examiner and its candidate."""

    def __init__(self, db: pg.Db, clock: FakeClock, ex: Person | None = None, cand: Person | None = None, **over: Any):
        self.db, self.clock = db, clock
        self.ex, self.cand = ex or examiner(db), cand or Person()
        self.token = ""
        self.view = self.ex.good("POST", "/exams", {"title": "Class 12 Maths", "mode": "scribe", "base_minutes": 60, "candidate": "Roll 7", "questions": QUESTIONS, **over})
        self.id = self.view["id"]

    def e(self, what: str, body: Any = None, **kw: Any):
        return self.ex.at("POST", f"/exams/{self.id}/{what}", {**BY, **(body or {})}, **kw)

    def c(self, what: str, body: Any = None, verb: str = "POST", **kw: Any):
        return self.cand.at(verb, f"/exams/{self.id}/{what}", body if verb == "GET" else body or {}, **{"token": self.token, **kw})

    def approve(self) -> Exam:
        for q in self.view["questions"]:
            assert self.e(f"questions/{q['id']}/approve").status_code == 200
        return self

    def join(self) -> Exam:
        code = self.ex.good("POST", f"/exams/{self.id}/invite", {})["code"]
        assert self.cand.good("POST", "/exams/join", {"code": code})["id"] == self.id
        return self

    def ready(self) -> Exam:
        self.cand.good("POST", f"/exams/{self.id}/ready", {"notice_version": NOTICE_VERSION, "understood": True})
        return self

    def connect(self, **body: Any) -> Exam:
        self.token = self.cand.good("POST", f"/exams/{self.id}/connect", body)["token"]
        return self

    def live(self) -> Exam:
        self.approve().join().ready()
        r = self.e("start")
        assert r.status_code == 200 and r.json()["state"] == "live", r.text
        return self.connect()

    def say(self, text: str, q: str = "q1", command: bool = False, seq: int | None = None, **kw: Any):
        return self.c(f"questions/{q}/words", {"text": text, "client_seq": seq or next(_n), "as_command": command}, **kw)

    def said(self, *a: Any, **kw: Any) -> Any:
        r = self.say(*a, **kw)
        assert r.status_code == 200, r.text
        return r.json()

    def submit(self) -> Exam:
        for step in ("request", "confirm"):
            r = self.c("submit", {"step": step})
            assert r.status_code == 200, r.text
        return self

    def state(self) -> str:
        return self.ex.good("GET", f"/exams/{self.id}")["state"]
