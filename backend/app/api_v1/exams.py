"""Exams of accounts. The engine is the trust layer's (app/trust, the one of /v1), unchanged: states, clock, policy, chains, op gate, tokens and the
signed record. Here are its store in PostgreSQL, who may act (an account, and for a candidate a policy token too), and the compiler.

Everything runs as scribe_exam, under row security. What the database holds by itself is in migration 0005.
"""
from __future__ import annotations

import hashlib
import json
import re
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from ..trust import audit, tokens
from ..trust.canonical import H, canonical, loads
from ..trust.chain import head_of, make_entry
from ..trust.citations import ESTABLISHED
from ..trust.errors import Refusal, forbidden
from ..trust.exam import ExamSession
from ..trust.keys import b64url
from ..trust.ops import MAX_OPS, check_shape, propose, replay
from ..trust.repo import Document, Repository, SessionRow, Tx
from ..trust.service import Auth, Service
from ..trust.verify import Verifier
from .compiler import Compiler
from .db import Database
from .documents import _time, not_found, path_id
from .errors import ApiError

OPEN, OVER = ("live", "paused", "time_up"), ("submitted", "signed_off", "closed")
MAX_ENTRIES, MAX_CHARACTERS = 1000, 200_000  # of one answer
MAX_TOTAL_MINUTES = 1200  # the sitting ends 24 hours after its start
HOURS = 24
NOTICE_VERSION = "2026-12-exam-1"
NOTICE = {
    "version": NOTICE_VERSION,
    "closed": "While you sit the exam, everything else in this account is closed on every device: documents, oral defence, the knowledge graph, exports, your data and closing the "
              f"account. It opens again when you submit, when the examiner closes the sitting, or {HOURS} hours after the start. Your settings stay open.",
    "recorded": ["Every word you give, exactly, with the time, and how it was given (the input layer and source that this app names).", "Every change to your answer, with its class (T0 or T1).",
                 "Start, pauses, time, submission and sign-off; words that came too late, outside the answer; attempts that were refused.",
                 "When this page said that it lost or got back the focus, or the network; a change of input source; each time you connect; when the server's clocks disagree."],
    "not_recorded": ["No camera and no sound.", "No keystrokes and no timing of typing.", "No screen, no other pages or programs, no location, no address or fingerprint of your device.",
                     "Nothing of your practice: no document, oral defence, knowledge graph, setting or sign-in detail. The examiner sees the name they wrote on the paper, not your account."],
    "never": ["Nothing is submitted for you. When the time is up, input closes and you can still submit.", "Nothing is checked, corrected, suggested or graded. Questions are about notation only."],
    "kept": "The exam's record is kept for the examining body, also after your account is closed.",
}
ABSENT = "This code cannot be used. Ask the examiner for another."
KEPT_ONLY = "SCRIBE could not work on these words. They are kept in your answer's record exactly as given, and your answer did not change. You can say them again."
ESTABLISHED_HERE = (*ESTABLISHED, "the content is what SCRIBE's compiler makes of the cited words in this mode, with its grounding check, run by this server (entries marked as not worked on excepted)",
                    "the candidate and the examiner were signed in, each to one account, for every call")
NOT_ESTABLISHED_HERE = ("that the ledger holds what was really spoken", "who was at the candidate's device: that is for the invigilator", "that the content is right: nothing was graded or checked")


class Sitting(ExamSession):
    """The sitting of the trust layer, and one more end: closed without a submission."""

    def closed_reason(self) -> str | None:
        return "The sitting was closed. Nothing was submitted." if self.state == "closed" else super().closed_reason()

    def _require(self, states: tuple[str, ...], what: str) -> None:
        if self.state == "closed":
            raise Refusal("session_closed", f"You cannot {what}: the sitting was closed.", state="closed")
        super()._require(states, what)

    def close(self, reason: str, by: str) -> None:
        self._examiner(by)
        self._require(("draft", "questions_approved", *OPEN), "close the sitting")
        self._end("examiner", reason, by)

    def lapse(self) -> None:
        self._end("system", f"{HOURS} hours have passed since the start.")

    def _end(self, actor: str, reason: str, by: str | None = None) -> None:
        was = self.state
        self._stop()
        self.d["state"] = "closed"
        self._drop_pending("closed")
        self._write("closed", actor, {"reason": reason, "from": was, "submitted": False}, by)

    def add_extra_time(self, minutes: float, reason: str, by: str) -> None:
        if self._total() / 60000 + minutes > MAX_TOTAL_MINUTES:
            raise forbidden(f"A sitting has at most {MAX_TOTAL_MINUTES} minutes in all.")
        super().add_extra_time(minutes, reason, by)


# --- the store -----------------------------------------------------------------------------------------------------------

_PARTY = "examiner_id = :e and exam_id = :x"


class PgTx(Tx):
    """One transaction of one user, as scribe_exam. The exam's row is locked by session(), so that calls about it come one after another."""

    def __init__(self, s: Session, user: UUID):
        self.s, self.user = s, user
        self.row: dict[str, Any] = {}
        self.data: dict[str, Any] = {}

    def _all(self, sql: str, **kw: Any) -> list[Any]:
        return list(self.s.execute(text(sql), {"e": self.row.get("examiner_id"), "x": self.row.get("id"), **kw}).mappings())

    def _run(self, sql: str, **kw: Any) -> int:
        return self.s.execute(text(sql), {"e": self.row.get("examiner_id"), "x": self.row.get("id"), "u": self.user, **kw}).rowcount

    def session(self, id: str) -> SessionRow | None:
        r = self.s.execute(text("select e.examiner_id, e.id, e.candidate_id, e.mode, e.state, e.candidate_name, e.data::text as data, e.ready_at, e.started_at, e.created_at, "
                                "e.started_at + interval '24 hours' as until, coalesce(e.started_at + interval '24 hours' <= now(), false) as lapsed "
                                "from scribe.exams e where e.id = :i and :u in (e.examiner_id, e.candidate_id) for no key update"), {"i": UUID(id), "u": self.user}).mappings().one_or_none()
        if r is None:
            return None
        self.row, self.data = dict(r), loads(r["data"])
        return SessionRow(str(r["id"]), r["mode"], r["state"], self.data)

    @property
    def role(self) -> str:
        return "examiner" if self.row["examiner_id"] == self.user else "candidate"

    def is_examiner(self) -> bool:
        return bool(self._all("select 1 from scribe.examiners where user_id = :u and revoked_at is null", u=self.user))

    def open_sessions(self) -> list[SessionRow]:
        return []

    def add_session(self, s: SessionRow, ts: int) -> None:
        raise NotImplementedError

    def save_session(self, id: str, state: str, data: dict[str, Any]) -> None:
        self._run("update scribe.exams set state = :s, data = cast(:d as jsonb) where examiner_id = :e and id = :x", s=state, d=canonical(data))
        self.row["state"], self.data = state, data

    def session_log(self, session_id: str) -> list[dict[str, Any]]:
        return [loads(r["entry"]) for r in self._all(f"select entry::text as entry from scribe.exam_log where {_PARTY} order by seq")]

    def append_session_log(self, session_id: str, entries: list[dict[str, Any]]) -> None:
        for e in entries:
            self._run("insert into scribe.exam_log (examiner_id, exam_id, seq, entry, prev_hash, hash) values (:e, :x, :n, cast(:j as jsonb), :p, :h)",
                      n=e["seq"], j=canonical(e), p=e["prevHash"], h=e["hash"])

    # one answer for each question; its id names both
    def add_document(self, d: Document, ts: int) -> None:
        pass

    def _doc(self, sid: str, qid: str) -> Document:
        return Document(f"{sid}.{qid}", self.row["mode"], sid, qid, None)

    def document(self, id: str) -> Document | None:
        raise NotImplementedError

    def session_documents(self, session_id: str) -> list[Document]:
        return [self._doc(session_id, q["id"]) for q in self.data["questions"]]

    def ledger(self, document_id: str) -> list[dict[str, Any]]:
        return [{"seq": r["seq"], "ts": r["ts"], "layer": r["layer"], "source": r["source"], "kind": r["kind"], "text": r["text"], "prevHash": r["prev_hash"], "hash": r["hash"]}
                for r in self.words(document_id)]

    def words(self, document_id: str) -> list[Any]:
        return self._all(f"select seq, ts, layer, source, kind, text, worked, prev_hash, hash from scribe.exam_words where {_PARTY} and question_id = :q order by seq",
                         q=document_id.partition(".")[2])

    def append_ledger(self, document_id: str, entry: dict[str, Any], worked: bool = False) -> None:
        self._run("insert into scribe.exam_words (examiner_id, exam_id, candidate_id, question_id, seq, ts, layer, source, kind, text, worked, prev_hash, hash) "
                  "values (:e, :x, :u, :q, :n, :t, :l, :s, :k, :w, :y, :p, :h)", q=document_id.partition(".")[2], n=entry["seq"], t=int(entry["ts"]), l=entry["layer"], s=entry["source"],
                  k=entry["kind"], w=entry["text"], y=worked, p=entry["prevHash"], h=entry["hash"])

    def ops(self, document_id: str) -> list[dict[str, Any]]:
        return [loads(r["op"]) for r in self._all(f"select op::text as op from scribe.exam_ops where {_PARTY} and question_id = :q order by seq", q=document_id.partition(".")[2])]

    def append_ops(self, document_id: str, ops: list[dict[str, Any]]) -> None:
        for o in ops:
            self._run("insert into scribe.exam_ops (examiner_id, exam_id, candidate_id, question_id, seq, op, prev_hash, hash) values (:e, :x, :u, :q, :n, cast(:j as jsonb), :p, :h)",
                      q=document_id.partition(".")[2], n=o["seq"], j=canonical(o), p=o["prevHash"], h=o["hash"])

    def answer(self, document_id: str) -> dict[str, Any] | None:
        r = self._all(f"select words, ops, engine, withheld, shown from scribe.exam_answers where {_PARTY} and question_id = :q", q=document_id.partition(".")[2])
        return dict(r[0]) if r else None

    def keep_answer(self, document_id: str, words: int, ops: int, engine: str, withheld: list[str], shown: dict[str, Any]) -> None:
        self._run("insert into scribe.exam_answers (examiner_id, exam_id, candidate_id, question_id, words, ops, engine, withheld, shown) values (:e, :x, :u, :q, :w, :o, :g, cast(:h as jsonb), "
                  "cast(:s as jsonb)) on conflict (examiner_id, exam_id, question_id) do update set words = excluded.words, ops = excluded.ops, engine = excluded.engine, "
                  "withheld = excluded.withheld, shown = excluded.shown",
                  q=document_id.partition(".")[2], w=words, o=ops, g=engine, h=canonical(withheld), s=canonical(shown))

    def add_token(self, jti: str, session_id: str, role: str, exp: int, ts: int) -> None:
        self._run("insert into scribe.exam_tokens (examiner_id, exam_id, jti, role, exp, issued) values (:e, :x, :j, :r, :t, :n)", j=jti, r=role, t=exp, n=ts)

    def token(self, jti: str) -> tuple[str, str, str | None] | None:
        r = self._all("select t.exam_id, t.role, r.reason from scribe.exam_tokens t left join scribe.exam_revocations r on r.examiner_id = t.examiner_id and r.exam_id = t.exam_id "
                      "and r.jti = t.jti where t.examiner_id = :e and t.exam_id = :x and t.jti = :j", j=jti)
        return (str(r[0]["exam_id"]), r[0]["role"], r[0]["reason"]) if r else None

    def connected(self, now: int) -> bool:
        return bool(self._all("select 1 from scribe.exam_tokens t where t.examiner_id = :e and t.exam_id = :x and t.exp > :n and not exists (select 1 from scribe.exam_revocations r "
                              "where r.examiner_id = t.examiner_id and r.exam_id = t.exam_id and r.jti = t.jti) limit 1", n=now))

    def revoke_tokens(self, session_id: str, role: str, reason: str, ts: int) -> None:
        self._run("insert into scribe.exam_revocations (examiner_id, exam_id, jti, reason, ts) select t.examiner_id, t.exam_id, t.jti, :r, :n from scribe.exam_tokens t "
                  "where t.examiner_id = :e and t.exam_id = :x and t.role = :w and not exists (select 1 from scribe.exam_revocations r "
                  "where r.examiner_id = t.examiner_id and r.exam_id = t.exam_id and r.jti = t.jti)", r=reason, n=ts, w=role)

    def remembered(self, scope: str, key: str) -> tuple[str, dict[str, Any]] | None:
        r = self._all(f"select request_hash, response::text as response from scribe.exam_requests where {_PARTY} and user_id = :u and scope = :s and key = :k", u=self.user, s=scope, k=key)
        return (r[0]["request_hash"], loads(r[0]["response"])) if r else None

    def remember(self, scope: str, key: str, request_hash: str, response: dict[str, Any]) -> None:
        self._run("insert into scribe.exam_requests (examiner_id, exam_id, user_id, scope, key, request_hash, response) values (:e, :x, :u, :s, :k, :h, cast(:r as jsonb))",
                  s=scope, k=key, h=request_hash, r=canonical(response))


class PgRepository(Repository):
    def __init__(self, db: Database, user: UUID):
        self.db, self.user = db, user

    @contextmanager
    def write(self) -> Iterator[PgTx]:
        with self.db.exam_session(self.user) as s:
            yield PgTx(s, self.user)


class _Arrived:
    """The clock as it was when a call came. What came in time is not late because it was worked on."""

    def __init__(self, clock: Any):
        self._w, self._m = clock.wall(), clock.mono()

    def wall(self) -> float:
        return self._w

    def mono(self) -> float:
        return self._m


# --- codes and marks -------------------------------------------------------------------------------------------------------

_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"  # no I, L, O, U


def new_code() -> str:
    c = "".join(secrets.choice(_LETTERS) for _ in range(16))  # 80 bits
    return "-".join(c[i:i + 4] for i in range(0, 16, 4))


def code_hash(code: str) -> str | None:
    c = re.sub(r"[\s-]", "", code).upper().replace("O", "0").replace("I", "1").replace("L", "1")
    return hashlib.sha256(b"scribe-invite@1\n" + c.encode()).hexdigest() if re.fullmatch(f"[{_LETTERS}]{{16}}", c) else None


def account_mark(exam: UUID, user: UUID) -> str:
    """Binds a record to an account without naming it: it can be compared by whoever knows the account's id, and says nothing else."""
    return hashlib.sha256(f"scribe-candidate@1\n{exam}\n{user}".encode()).hexdigest()


# --- what is done -----------------------------------------------------------------------------------------------------------

class Exams(Service):
    """The service of the trust layer for one signed-in user. `auth` is the policy token of a candidate's call; None where a candidate needs none."""

    def __init__(self, db: Database, user: UUID, kit: Any, compiler: Compiler):
        super().__init__(PgRepository(db, user), signer=kit.signer, examiner_secret=None, clock=kit.clock, boot=kit.boot, verifier=NO_CHECKS, ttl_ms=12 * 3600_000)
        self.db, self.user, self.compiler = db, user, compiler

    def require_secret(self, auth: Any) -> None:
        raise forbidden("There is no examiner's secret here.")

    @contextmanager
    def _exam(self, sid: str, auth: Auth | None, roles: tuple[str, ...], *, allow_closed: bool = False, by_secret: bool = False, clock: Any = None) -> Iterator[Any]:
        refused: Refusal | None = None
        with self.repo.write() as tx:
            row = tx.session(sid)
            if row is None:
                raise not_found()
            if row.data["state"] != row.state or row.data["meta"]["mode"] != row.mode:
                raise forbidden("The stored session contradicts itself, so it is refused.", reason="corrupt_session")
            if tx.role not in roles:
                raise forbidden(f"This is for the {' or '.join(roles)}, not the {tx.role}.", reason="wrong_role")
            s = Sitting(row.data, clock or self.clock, self.boot)
            grant = tokens.Grant(tx.role, "")
            if tx.role == "candidate" and auth is not None:
                grant = tokens.check(self.signer, tx, auth.policy, session=row, comp=s.compensatory(), now=self._now(), roles=("candidate",))
            s.tick()
            if tx.row["lapsed"] and s.state in OPEN:
                s.lapse()
                tx.revoke_tokens(sid, "candidate", "closed", self._now())
            try:
                if grant.closed and not allow_closed:
                    raise Refusal("session_closed", "The answers have been submitted, so the exam is closed.", state=s.state)
                yield tx, s, grant, row
            except Refusal as e:
                refused = e
            self._store(tx, sid, s, tx.row["state"])  # what is stored by now: the end of an exam is stored once
        if refused:
            raise refused

    def _store(self, tx: Tx, sid: str, s: ExamSession, was: str) -> None:
        if was not in ("signed_off", "closed"):  # sealed
            super()._store(tx, sid, s, was)

    # ---------------------------------------------------------------- the examiner
    def create(self, key: str, request: Any, paper: dict[str, Any], candidate: str) -> tuple[bool, dict[str, Any]]:
        self.signer  # no exam without one
        with self.repo.write() as tx:
            if not tx.is_examiner():
                raise ApiError("policy_forbidden", "Only an examiner can make an exam. An administrator makes an account an examiner.", reason="not_examiner")
            s = Sitting.create(paper, self.clock, self.boot, candidate)
            tx.row = {"examiner_id": self.user}
            made = tx._all("insert into scribe.exams (examiner_id, mode, candidate_name, data, create_key, request_hash) values (:e, :m, :c, cast(:d as jsonb), :k, :h) "
                           "on conflict (examiner_id, create_key) do nothing returning id", m=s.mode, c=candidate, d=canonical(s.d), k=key, h=H(request))
            if not made:
                old = tx._all("select id, request_hash from scribe.exams where examiner_id = :e and create_key = :k", k=key)[0]
                if old["request_hash"] != H(request):
                    raise ApiError("idempotency_key_reused", "This Idempotency-Key was used for another request.")
                sid = str(old["id"])
            else:
                sid = str(made[0]["id"])
                tx.session(sid)
                self._store(tx, sid, s, s.state)
        return bool(made), self.read(sid)

    def read(self, sid: str) -> dict[str, Any]:
        with self._exam(sid, None, ("candidate", "examiner")) as (tx, s, grant, _):
            return self._view_after_store(tx, sid, s, grant.role)

    def examiner_does(self, sid: str, action: str, args: dict[str, Any], key: str | None = None) -> dict[str, Any]:
        """key: for what would do something twice."""
        with self._exam(sid, None, ("examiner",)) as (tx, s, _, __):
            if action not in ("pause", "resume", "extend", "close") and not tx.is_examiner():
                raise ApiError("policy_forbidden", "This account is not an examiner any more.", reason="not_examiner")
            if action == "start":
                self.signer
            if key is not None and (done := self._replayed(tx, action, key, args)) is not None:
                return {**self._view_after_store(tx, sid, s), "replayed": True} | ({"question_id": done["id"]} if "id" in done else {})
            by, made = args.get("by", ""), {}
            match action:
                case "edit_paper": s.edit_paper(args["patch"], by)
                case "add_question": made = {"id": s.add_question(args["question"], by)["id"]}
                case "edit_question": s.edit_question(args["id"], args["patch"], by)
                case "remove_question": s.remove_question(args["id"], by)
                case "approve": s.approve_question(args["id"], by)
                case "start": s.start(by)
                case "pause": s.pause(args["reason"], by)
                case "resume": s.resume(by)
                case "extend": s.add_extra_time(args["minutes"], args["reason"], by)
                case "close":
                    s.close(args["reason"], by)
                    tx.revoke_tokens(sid, "candidate", "closed", self._now())
                case _: raise AssertionError(action)
            if len(s.d["questions"]) > 50:
                raise forbidden("An exam has at most 50 questions.")
            if key is not None:
                tx.remember(action, key, H(args), made)
            view = self._view_after_store(tx, sid, s)
            return {**view, "question_id": made["id"]} if made else view

    def invite(self, sid: str, hours: int) -> dict[str, Any]:
        code = new_code()
        with self._exam(sid, None, ("examiner",)) as (tx, s, _, __):
            if not tx.is_examiner():
                raise ApiError("policy_forbidden", "This account is not an examiner any more.", reason="not_examiner")
            if tx.row["candidate_id"] is not None:
                raise ApiError("exam_refused", "A candidate has joined this exam already.", reason="joined")
            if s.state not in ("draft", "questions_approved"):
                raise Refusal("session_closed", "Nobody can join this exam any more.", state=s.state)
            r = tx._all("insert into scribe.exam_invites (examiner_id, exam_id, code_hash, expires_at) values (:e, :x, :h, now() + make_interval(hours => :n)) "
                        "on conflict (examiner_id, exam_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at returning expires_at", h=code_hash(code), n=hours)
        return {"code": code, "expires_at": _time(r[0]["expires_at"]), "note": "Shown once. A new code ends this one."}

    def sign_off(self, sid: str, by: str, auth: Any = None) -> dict[str, Any]:
        with self._exam(sid, None, ("examiner",)) as (tx, s, _, __):
            s.check_sign_off(by)
            rec = self._record(tx, sid, s)
            problems = audit.record_problems(rec)
            heads = [q["heads"] for q in rec["questions"]]
            if not s.sign_off(by, problems, heads, _counts(rec)):
                return {"ok": False, "problems": problems}
            tx.revoke_tokens(sid, "candidate", "closed", self._now())
            receipt = {"format": audit.RECEIPT, "sessionId": sid, "mode": s.mode, "signedOffAt": s.new_entries[-1]["ts"], "by": by.strip(),
                       "sessionLog": {"count": s.d["logCount"], "head": s.d["logHead"]}, "heads": heads}
            return {"ok": True, "problems": [], "receipt": audit.signed(self.signer, receipt)}

    def log(self, sid: str) -> dict[str, Any]:
        """What happened around the answers. The answers' own chains are the candidate's until they are handed in."""
        with self._exam(sid, None, ("examiner",)) as (tx, s, _, __):
            if s.state not in OVER:
                log = tx.session_log(sid) + s.new_entries
                fault = audit.session_log_fault(log)
                return {"state": s.state, "session": log, "heads": None, "problems": [f"The session log does not verify: {fault}."] if fault else []}
            rec = self._record(tx, sid, s)
            return {"state": s.state, "session": rec["session"], "heads": [q["heads"] for q in rec["questions"]], "problems": audit.record_problems(rec) if tx.row["started_at"] else []}

    def record(self, sid: str) -> dict[str, Any]:
        with self._exam(sid, None, ("examiner",)) as (tx, s, _, __):
            if s.state not in OVER or tx.row["started_at"] is None:
                raise forbidden("The record can be exported only after submission, or when a sitting was closed.", state=s.state)
            return audit.signed(self.signer, self._record(tx, sid, s))

    def script(self, sid: str) -> dict[str, Any]:
        """Answer, transcript and transformation report, made from the record and verified by the code of web/src/core/exam/bundle.ts."""
        env = self.record(sid)
        if env["record"]["state"] == "closed":
            raise forbidden("This sitting was closed without a submission, so there is a record and no answer script.", state="closed")
        out = self.compiler.run({"op": "script", "signed": json.loads(canonical(env)), "publicKey": b64url(self.signer.public)})
        if out["digest"] != env["digest"] or out["signature"] is not True:
            raise ApiError("internal_error", "The record could not be read back.")
        return {"digest": env["digest"], "problems": out["problems"], "bundle": out["bundle"]}

    def _record(self, tx: Tx, sid: str, s: ExamSession) -> dict[str, Any]:
        questions = []
        for q in s.d["questions"]:
            doc = f"{sid}.{q['id']}"
            ledger, ops = tx.ledger(doc), tx.ops(doc)
            questions.append({"id": q["id"], "number": q["number"], "documentId": doc, "transcript": ledger, "ops": ops, "withheld": (tx.answer(doc) or {}).get("withheld", []),
                              "notWorkedOn": [w["seq"] for w in tx.words(doc) if not w["worked"]], "heads": audit.question_heads(q["id"], ledger, ops)})
        return audit.make_record(sessionId=sid, mode=s.mode, state=s.state, candidate=s.d["candidate"], candidateAccount=account_mark(UUID(sid), tx.row["candidate_id"]),
                                 generatedAt=self._now(), paper=s.paper(), session=tx.session_log(sid) + s.new_entries, questions=questions,
                                 established=list(ESTABLISHED_HERE), notEstablished=list(NOT_ESTABLISHED_HERE),
                                 notice="The signature shows that the SCRIBE server holding this key made this record and that it was not changed since. It does not show that the ledger "
                                        "holds what was really said. Names are as the examiner wrote them; candidateAccount is a hash that binds the record to one account of this server.")

    # ---------------------------------------------------------------- both
    def _view(self, tx: Tx, sid: str, s: ExamSession, role: str) -> dict[str, Any]:
        out = super()._view(tx, sid, s, role)
        r = tx.row
        out |= {"role": role, "candidate": s.d["candidate"], "joined": r["candidate_id"] is not None, "ready_at": _time(r["ready_at"]) if r["ready_at"] else None,
                "started_at": _time(r["started_at"]) if r["started_at"] else None, "closes_at": _time(r["until"]) if r["until"] else None,
                "check_mark": account_mark(UUID(sid), r["candidate_id"])[:8].upper() if r["candidate_id"] else None}
        if role == "candidate":
            if r["started_at"] is None:  # also when it was closed before it began: the paper is still the examiner's
                out.pop("questions", None)
            out |= {"notice": NOTICE, "connected": tx.connected(self._now())}
        return out

    def listed(self) -> list[dict[str, Any]]:
        with self.repo.write() as tx:
            rows = tx._all("select e.id, e.mode, e.state, e.candidate_name, e.data -> 'meta' ->> 'title' as title, e.examiner_id = :u as mine, e.created_at, e.started_at, "
                           "e.candidate_id is not null as joined from scribe.exams e where :u in (e.examiner_id, e.candidate_id) order by e.created_at desc, e.id", u=self.user)
        return [{"id": str(r["id"]), "role": "examiner" if r["mine"] else "candidate", "title": r["title"], "mode": r["mode"], "state": r["state"], "candidate": r["candidate_name"],
                 "joined": r["joined"], "created_at": _time(r["created_at"]), "started_at": _time(r["started_at"]) if r["started_at"] else None} for r in rows]

    # ---------------------------------------------------------------- the candidate
    def join(self, code: str) -> str:
        h = code_hash(code)
        if h is None:
            raise ApiError("not_found", ABSENT)
        with self.db.exam_session(self.user, invite=h) as s:
            r = s.execute(text("select e.id, e.examiner_id, e.candidate_id, e.state, i.expires_at > now() as good from scribe.exam_invites i join scribe.exams e on e.examiner_id = i.examiner_id "
                               "and e.id = i.exam_id where i.code_hash = :h for update of e"), {"h": h}).mappings().one_or_none()
            if r is not None and r["examiner_id"] == self.user:
                raise ApiError("policy_forbidden", "An examiner cannot sit their own exam.", reason="own_exam")
            if r is not None and r["candidate_id"] == self.user:
                return str(r["id"])  # the answer to an earlier call was lost
            if r is None or not r["good"] or r["state"] not in ("draft", "questions_approved"):
                raise ApiError("not_found", ABSENT)
            s.execute(text("update scribe.exams set candidate_id = :u where examiner_id = :e and id = :i"), {"u": self.user, "e": r["examiner_id"], "i": r["id"]})
            return str(r["id"])

    def ready(self, sid: str) -> dict[str, Any]:
        with self._exam(sid, None, ("candidate",)) as (tx, s, _, __):
            s._require(("draft", "questions_approved"), "say that you are ready")
            tx._run("update scribe.exams set ready_at = now() where examiner_id = :e and id = :x")
        return self.read(sid)

    def connect(self, sid: str, take_over: bool) -> dict[str, Any]:
        with self._exam(sid, None, ("candidate",)) as (tx, s, _, row):
            if s.state in OVER:
                raise Refusal("session_closed", s.closed_reason() or "The exam is closed.", state=s.state)
            there = tx.connected(self._now())
            if there and not take_over:
                raise ApiError("connected_elsewhere", "This exam is open on another device or page, or this page was closed. Taking over ends the other one.")
            token, exp = tokens.issue(self.signer, tx, session=SessionRow(sid, s.mode, s.state, s.d), role="candidate", candidate=s.d["candidate"], comp=s.compensatory(), now=self._now(),
                                      ttl_ms=self.ttl_ms)
            s.record_integrity("online", "Connected. The connection before this one was ended." if there else "Connected.")
            return {"token": token, "expires": exp, **self._view_after_store(tx, sid, s, "candidate")}

    def submit(self, sid: str, step: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("candidate",)) as (tx, s, _, __):
            if step == "cancel":
                return {"cancelled": s.cancel_submit(), "state": s.state}
            heads, empty, held = [], [], []
            for q in s.d["questions"]:
                doc = f"{sid}.{q['id']}"
                ledger, ops = tx.ledger(doc), tx.ops(doc)
                heads.append(audit.question_heads(q["id"], ledger, ops))
                withheld = (tx.answer(doc) or {}).get("withheld", [])
                held += [{"id": q["id"], "number": q["number"], "count": len(withheld)}] if withheld else []
                if not set(replay(ops)) - set(withheld):
                    empty.append(q["number"])
            if step == "request":
                s.request_submit(empty)
                return {"awaitingSubmitConfirm": True, "unanswered": empty, "state": s.state, "timing": s.timing()}
            s.confirm_submit(heads, held)
            tx.revoke_tokens(sid, "candidate", "closed", self._now())
            return {"state": s.state, "heads": heads}

    def question(self, sid: str, qid: str, auth: Auth | None) -> dict[str, Any]:
        """The candidate's own answer, as it was kept. During the sitting the page must be the one that is connected."""
        with self._exam(sid, None, ("candidate",)) as (tx, s, _, row):
            if s.state in OPEN:
                tokens.check(self.signer, tx, auth.policy if auth else [], session=row, comp=s.compensatory(), now=self._now(), roles=("candidate",))
            self._started(s)
            if tx.row["started_at"] is None:  # closed before it began
                raise Refusal("session_closed", "The exam was never started.", state=s.state)
            return self._answer(tx, s, self._question(s, sid, qid))

    def _question(self, s: ExamSession, sid: str, qid: str) -> str:
        if all(q["id"] != qid for q in s.d["questions"]):
            raise not_found()
        return f"{sid}.{qid}"

    def _answer(self, tx: PgTx, s: ExamSession, doc: str) -> dict[str, Any]:
        a = tx.answer(doc)
        words = [{"seq": w["seq"], "ts": w["ts"], "kind": w["kind"], "text": w["text"], "worked": w["worked"], "layer": w["layer"], "source": w["source"], "hash": w["hash"]} for w in tx.words(doc)]
        return {"question_id": doc.partition(".")[2], "state": s.state, "words": words, "head_seq": a["ops"] if a else 0, "withheld": len(a["withheld"]) if a else 0,
                "answer": a["shown"] if a else {"objects": [], "withheld": 0, "expects": None, "can_undo": False, "can_redo": False}}

    def words(self, sid: str, qid: str, body: dict[str, Any], auth: Auth) -> dict[str, Any]:
        """Words for an answer: kept exactly, always; and worked on by the compiler, when it can."""
        arrived, scope, key = _Arrived(self.clock), f"words:{qid}", str(body["client_seq"])
        for _ in range(3):
            with self._exam(sid, auth, ("candidate",), allow_closed=True, clock=arrived) as (tx, s, grant, _row):
                doc = self._question(s, sid, qid)
                if (done := self._replayed(tx, scope, key, body)) is not None:
                    return {**done, **self._answer(tx, s, doc)}
                self._room(tx, s, grant, doc, body, key)
                module, mode = next(q["module"] for q in s.d["questions"] if q["id"] == qid), s.mode
                before = [{k: w[k] for k in ("seq", "text", "kind", "layer", "source", "worked")} for w in tx.words(doc)]
            out, why = self._work(module, mode, before, body)
            with self._exam(sid, auth, ("candidate",), allow_closed=True, clock=arrived) as (tx, s, grant, _row):
                if (done := self._replayed(tx, scope, key, body)) is not None:
                    return {**done, **self._answer(tx, s, doc)}
                self._room(tx, s, grant, doc, body, key)
                if len(tx.words(doc)) != len(before):
                    continue  # other words came first: what was worked out does not follow them
                said = self._settle(tx, s, doc, body, out, why)
                tx.remember(scope, key, H(body), said)
                return {**said, **self._answer(tx, s, doc)}
        raise ApiError("busy", "Other words for this answer came at the same moment. Send these again; nothing was lost here.")

    def _room(self, tx: PgTx, s: Sitting, grant: tokens.Grant, doc: str, body: dict[str, Any], key: str) -> None:
        kind = _plain_kind(body)
        if s.state == "closed":  # its log takes nothing more, so it is not said that the words were kept
            raise Refusal("session_closed", s.closed_reason() or "", state=s.state, words_kept=False)
        self._open_for_words(tx, s, grant, Document(doc, s.mode, tx.row["id"], doc.partition(".")[2], None), {**body, "kind": kind}, key)
        there = tx.words(doc)
        if len(there) >= MAX_ENTRIES or sum(len(w["text"]) for w in there) + len(body["text"]) > MAX_CHARACTERS:
            h = H(body)
            if tx.remembered(f"late:{doc}", f"{key}:{h}") is None:
                s.record_refused_words(doc.partition(".")[2], body["text"], kind, body["input_layer"], body["input_source"])
                tx.remember(f"late:{doc}", f"{key}:{h}", h, {"kept": True})
            raise Refusal("payload_too_large", "This answer is full. These words were kept in the session record, outside the answer.", words_kept=True)

    def _work(self, module: str, mode: str, before: list[dict[str, Any]], body: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
        try:
            out = self.compiler.run({"op": "answer", "answer": {"module": module, "mode": mode, "words": before, "next": {
                "text": body["text"], "command": body["as_command"], "layer": body["input_layer"], "source": body["input_source"]}}})
        except ApiError as e:
            return None, e.extra.get("reason", e.code)
        good = (isinstance(out, dict) and out.get("kind") in ("dictation", "command", "answer") and isinstance(out.get("say"), str) and isinstance(out.get("ops"), list)
                and isinstance(out.get("shown"), dict) and isinstance(out.get("withheld"), list) and all(isinstance(x, str) for x in out["withheld"]) and _storable(out))
        return (out, None) if good else (None, "bad_output")

    def _settle(self, tx: PgTx, s: Sitting, doc: str, body: dict[str, Any], out: dict[str, Any] | None, why: str | None) -> dict[str, Any]:
        ledger, log, now = tx.ledger(doc), tx.ops(doc), self._now()
        kind = out["kind"] if out else _plain_kind(body)
        e = make_entry(head_of(ledger), len(ledger) + 1, now, body["input_layer"], body["input_source"], kind, body["text"])
        new: list[dict[str, Any]] = []
        if out:
            try:
                new = _changes(out["ops"], log, [*ledger, e], s.mode, now)
            except (Refusal, KeyError, TypeError, ValueError, AttributeError):
                out, why = None, "not_the_same"  # the engine changed under the sitting, or an op the gate does not let through: nothing of it is taken
        tx.append_ledger(doc, e, worked=out is not None)
        if out:
            tx.append_ops(doc, new)
            tx.keep_answer(doc, e["seq"], len(log) + len(new), self.compiler.engine, out["withheld"], out["shown"])
        return {"seq": e["seq"], "ts": e["ts"], "prevHash": e["prevHash"], "hash": e["hash"], "kind": kind, "worked": out is not None, "changed": bool(new),
                **({"ok": bool(out.get("ok")), "say": out["say"], "result": str(out.get("result")), **({"code": str(out["code"])} if out.get("code") else {})} if out
                   else {"ok": False, "say": KEPT_ONLY, "result": "error", "code": "not_worked_on", "reason": why})}


def _plain_kind(body: dict[str, Any]) -> str:
    """Without the engine: a command when it was sent or said as one. (An answer is one only to what the engine asked.)"""
    return "command" if body["as_command"] or re.match(r"^\s*scribe\b", body["text"], re.I) else "dictation"


def _storable(x: Any) -> bool:
    if isinstance(x, str):
        return "\x00" not in x and not any("\ud800" <= c <= "\udfff" for c in x)
    if isinstance(x, dict):
        return all(_storable(k) and _storable(v) for k, v in x.items())
    return all(_storable(v) for v in x) if isinstance(x, list) else True


def _content(o: dict[str, Any]) -> str:
    return canonical({k: v for k, v in o.items() if k not in ("ts", "prevHash", "hash")})


def _changes(said: list[dict[str, Any]], log: list[dict[str, Any]], ledger: list[dict[str, Any]], mode: str, now: int) -> list[dict[str, Any]]:
    """The engine's changes after those that are stored, through the trust layer's own gate and sealed by it. They must come out as the engine made them."""
    if len(said) < len(log) or len(said) > MAX_OPS or any(_content(a) != _content(b) for a, b in zip(log, said)):
        raise ValueError("the stored changes are not what the words make")
    work, rest = list(log), said[len(log):]
    while rest:
        group = [o for o in rest if o["group"] == rest[0]["group"]]
        if group != rest[:len(group)]:
            raise ValueError("a group in pieces")
        specs = [{k: v for k, v in o.items() if k in ("kind", "target", "node", "path", "attr", "after", "transform", "actor", "label")} for o in group]
        made = propose(work, check_shape(specs), mode, ledger, now)
        if [_content(o) for o in made] != [_content(o) for o in group] or any(o["actor"] not in ("student", "system") for o in made):
            raise ValueError("the gate made something else of it")
        work += made
        rest = rest[len(group):]
    return work[len(log):]


def _counts(rec: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"id": q["id"], "number": q["number"], "count": len(q["withheld"])} for q in rec["questions"] if q["withheld"]]


NO_CHECKS = Verifier()  # the trust layer wants one; nothing here calls it, and it starts no process until it is asked

__all__ = ["Exams", "NOTICE", "NOTICE_VERSION", "Sitting", "path_id"]
