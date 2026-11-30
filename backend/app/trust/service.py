"""What each call does, inside one transaction. Server state decides the mode; a request never does."""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import audit, tokens
from .canonical import H
from .chain import head_of, make_entry
from .citations import ESTABLISHED, NOT_ESTABLISHED
from .errors import Refusal, forbidden, invalid
from .exam import Clock, ExamSession, SystemClock
from .keys import KeyError_, Signer, b64url, load_signer
from .ops import check_shape, propose, propose_undo, replay
from .policy import require_cap
from .repo import Document, Repository, SessionRow, SqliteRepository, Tx
from .verify import BUDGET_MS, VERSION, Verifier, parse_request

DATA_DIR = Path(__file__).resolve().parents[2] / ".scribe"  # git-ignored
MIN_SECRET = 16
MAX_LEDGER = 20_000
EXAM_ACTORS = ("student", "system")
PRACTICE_ACTORS = ("student", "system", "ai_proposal")
# No object is ever withheld by the server, because it cannot run the grounding rules. The record says so.
WITHHELD: list[Any] = []


@dataclass(frozen=True)
class Auth:
    """The credential headers of one call, as sent (a list, so that a repeated header can be refused)."""
    policy: list[str]
    examiner: list[str]
    document: list[str]


def _not_found(what: str) -> Refusal:
    return Refusal("not_found", f"There is no such {what}.")


def _citation_note(mode: str) -> dict[str, Any]:
    if mode == "practice":
        return {"checked": False, "full_grounding": False, "note": "Practice mode is not citation-checked."}
    return {"checked": True, "full_grounding": False, "established": list(ESTABLISHED), "not_established": list(NOT_ESTABLISHED)}


def _int_env(name: str, default: int, top: int) -> int:
    try:
        return max(1, min(int(os.environ.get(name, default)), top))
    except ValueError:
        return default


class Service:
    def __init__(self, repo: Repository, *, signer: Signer | None, examiner_secret: str | None,
                 clock: Clock | None = None, boot: str | None = None, verifier: Verifier | None = None,
                 ttl_ms: int = 12 * 3600_000):
        self.repo = repo
        self._signer = signer
        secret = examiner_secret or ""
        self._secret = hashlib.sha256(secret.encode()).digest() if len(secret) >= MIN_SECRET else None
        self.clock = clock or SystemClock()
        self.boot = boot or getattr(self.clock, "boot", secrets.token_hex(16))
        self.verifier = verifier or Verifier()
        self.ttl_ms = ttl_ms

    @classmethod
    def from_env(cls) -> "Service":
        try:
            signer = load_signer(os.environ.get("SCRIBE_SIGNING_KEY"),
                                 Path(os.environ.get("SCRIBE_SIGNING_KEY_FILE") or DATA_DIR / "signing_key"))
        except KeyError_:
            signer = None  # every exam call is refused; nothing falls back to unsigned
        return cls(SqliteRepository(Path(os.environ.get("SCRIBE_DB_PATH") or DATA_DIR / "scribe.db")), signer=signer,
                   examiner_secret=os.environ.get("SCRIBE_EXAMINER_SECRET"),
                   verifier=Verifier(_int_env("SCRIBE_CHECKER_BUDGET_MS", BUDGET_MS, BUDGET_MS)),
                   ttl_ms=_int_env("SCRIBE_TOKEN_TTL_MINUTES", 720, 1440) * 60_000)

    # ---------------------------------------------------------------- authority
    @property
    def signer(self) -> Signer:
        if self._signer is None:
            raise forbidden("Exam calls are refused: the signing key cannot be used.", reason="no_signing_key")
        return self._signer

    def _now(self) -> int:
        return int(self.clock.wall())

    def require_secret(self, auth: Auth) -> None:
        if self._secret is None:
            raise forbidden("Examiner actions are refused: SCRIBE_EXAMINER_SECRET is not set (at least 16 characters).",
                            reason="examiner_not_configured")
        given = hashlib.sha256(auth.examiner[0].encode("utf-8", "surrogateescape")).digest() if len(auth.examiner) == 1 else b""
        if not hmac.compare_digest(given, self._secret):
            raise forbidden("This needs the examiner's authority.", reason="examiner_refused")

    @contextmanager
    def _exam(self, sid: str, auth: Auth, roles: tuple[str, ...], *, allow_closed: bool = False,
              by_secret: bool = False) -> Iterator[tuple[Tx, ExamSession, tokens.Grant, SessionRow]]:
        """One exam call: load, check the authority, tick, act, store. What happened before a refusal is stored too."""
        refused: Refusal | None = None
        with self.repo.write() as tx:
            row = tx.session(sid)
            if row is None:
                raise _not_found("exam session")
            if row.data["state"] != row.state or row.data["meta"]["mode"] != row.mode:
                raise forbidden("The stored session contradicts itself, so it is refused.", reason="corrupt_session")
            s = ExamSession(row.data, self.clock, self.boot)
            if by_secret:
                self.require_secret(auth)
                grant = tokens.Grant("examiner", "")
            else:
                grant = tokens.check(self.signer, tx, auth.policy, session=row, comp=s.compensatory(), now=self._now(), roles=roles)
            s.tick()
            try:
                if grant.closed and not allow_closed:
                    raise Refusal("session_closed", "The answers have been submitted, so the exam is closed.", state=s.state)
                yield tx, s, grant, row
            except Refusal as e:
                refused = e
            self._store(tx, sid, s, row.state)
        if refused:
            raise refused

    def _store(self, tx: Tx, sid: str, s: ExamSession, was: str) -> None:
        if was == "signed_off":
            return  # sealed
        tx.append_session_log(sid, s.new_entries)
        s.new_entries.clear()
        for qid in s.new_questions:
            tx.add_document(Document(f"d_{secrets.token_hex(12)}", s.mode, sid, qid, None), self._now())
        s.new_questions.clear()
        tx.save_session(sid, s.state, s.d)

    def _docs(self, tx: Tx, sid: str, s: ExamSession) -> dict[str, Document]:
        by_q = {d.question_id: d for d in tx.session_documents(sid)}
        return {q["id"]: by_q[q["id"]] for q in s.d["questions"] if q["id"] in by_q}

    @contextmanager
    def _document(self, did: str, auth: Auth, roles: tuple[str, ...] = ("candidate",), *, allow_closed: bool = False
                  ) -> Iterator[tuple[Tx, Document, ExamSession | None, tokens.Grant | None]]:
        with self.repo.write() as tx:
            doc = tx.document(did)
        if doc is None:
            raise _not_found("document")
        if doc.mode == "practice":
            if auth.policy or auth.examiner:
                raise forbidden("An exam credential cannot be used on a practice document.", reason="exam_credential_on_practice")
            given = hashlib.sha256(auth.document[0].encode("utf-8", "surrogateescape")).hexdigest() if len(auth.document) == 1 else ""
            if not hmac.compare_digest(given, doc.key_hash or "-"):
                raise forbidden("This practice document needs its document key (X-Scribe-Document-Key).", reason="document_key")
            with self.repo.write() as tx:
                yield tx, doc, None, None
            return
        assert doc.session_id
        with self._exam(doc.session_id, auth, roles, allow_closed=allow_closed) as (tx, s, grant, _):
            if doc.question_id not in {q["id"] for q in s.d["questions"]}:
                raise _not_found("document")
            yield tx, doc, s, grant

    def require_no_exam(self, did: str | None, auth: Auth) -> None:
        """For a call that must never run in an exam: no exam document, and no sitting open for input on this service."""
        if did is not None:
            with self.repo.write() as tx:
                doc = tx.document(did)
            if doc is None:
                raise _not_found("document")
            if doc.mode != "practice":
                raise forbidden("This document belongs to an exam.", reason="exam_document")
            with self._document(did, auth):
                pass
        with self.repo.write() as tx:
            rows = tx.open_sessions()
        for row in rows:
            s = ExamSession(row.data, self.clock, self.boot)  # a copy that is not stored
            s.tick()
            if s.state in ("live", "paused"):
                raise forbidden("A sitting is open on this service.", reason="sitting_open")

    # ---------------------------------------------------------------- idempotency
    def _replayed(self, tx: Tx, scope: str, key: str, request: Any) -> dict[str, Any] | None:
        hit = tx.remembered(scope, key)
        if hit is None:
            return None
        if hit[0] != H(request):
            raise invalid("This key was already used for a different request.")
        return {**hit[1], "replayed": True}

    # ---------------------------------------------------------------- documents
    def create_document(self, mode: str, auth: Auth) -> dict[str, Any]:
        if mode != "practice":
            raise forbidden("Exam documents are made by an exam session, not here.", reason="mode")
        if auth.policy or auth.examiner:
            raise forbidden("An exam credential cannot be used to make a practice document.", reason="exam_credential_on_practice")
        did, key = f"d_{secrets.token_hex(12)}", secrets.token_urlsafe(32)
        with self.repo.write() as tx:
            tx.add_document(Document(did, "practice", None, None, hashlib.sha256(key.encode()).hexdigest()), self._now())
        return {"id": did, "mode": "practice", "document_key": key}

    def read_document(self, did: str, auth: Auth, at_seq: int | None) -> dict[str, Any]:
        with self._document(did, auth, ("candidate", "examiner")) as (tx, doc, s, _):
            self._started(s)
            ledger, ops = tx.ledger(did), tx.ops(did)
            if at_seq is not None and not 0 <= at_seq <= len(ops):
                raise invalid("at_seq is not a version of this document")
            upto = ops if at_seq is None else ops[:at_seq]
            nodes = sorted(replay(upto).values(), key=lambda n: n["order"])
            return {"id": did, "mode": doc.mode, "head_seq": len(ops), "at_seq": len(upto), "nodes": nodes,
                    "op_head": head_of(ops), "ledger_count": len(ledger), "ledger_head": head_of(ledger)}

    def document_audit(self, did: str, auth: Auth) -> dict[str, Any]:
        with self._document(did, auth, ("candidate", "examiner")) as (tx, doc, s, _):
            self._started(s)
            ledger, ops = tx.ledger(did), tx.ops(did)
            return {"id": did, "mode": doc.mode, "ledger": ledger, "ops": ops,
                    "problems": audit.document_problems("Document", doc.mode, ledger, ops),
                    "heads": audit.question_heads(doc.question_id or did, ledger, ops)}

    def _started(self, s: ExamSession | None) -> None:
        if s is not None and s.state in ("draft", "questions_approved"):
            raise Refusal("session_closed", "The exam has not started.", state=s.state)

    def add_utterance(self, did: str, body: dict[str, Any], auth: Auth) -> dict[str, Any]:
        key = str(body["client_seq"])
        with self._document(did, auth, allow_closed=True) as (tx, doc, s, grant):
            done = self._replayed(tx, f"utterance:{did}", key, body)
            if done:
                return done
            if s is not None:
                self._open_for_words(tx, s, grant, doc, body, key)
            ledger = tx.ledger(did)
            if len(ledger) >= MAX_LEDGER:
                raise Refusal("payload_too_large", "The ledger is full.")
            e = make_entry(head_of(ledger), len(ledger) + 1, self._now(), body["input_layer"], body["input_source"],
                           body["kind"], body["text"])
            tx.append_ledger(did, e)
            out = {"utterance_id": e["seq"], "ts": e["ts"], "prevHash": e["prevHash"], "hash": e["hash"]}
            tx.remember(f"utterance:{did}", key, H(body), out)
            return out

    def _open_for_words(self, tx: Tx, s: ExamSession, grant: tokens.Grant | None, doc: Document, body: dict[str, Any], key: str) -> None:
        why = s.closed_reason()
        if not why and not (grant and grant.closed):
            s.note_input(body["input_layer"], body["input_source"])
            s.other_input()
            return
        # Never lose words: keep them in the session log, outside the answer, once. A sealed log takes nothing more.
        late, h = f"late:{doc.id}", H(body)
        if s.state != "signed_off" and tx.remembered(late, f"{key}:{h}") is None:
            s.record_refused_words(doc.question_id or "", body["text"], body["kind"], body["input_layer"], body["input_source"])
            tx.remember(late, f"{key}:{h}", h, {"kept": True})
        raise Refusal("session_closed", why or "The exam is closed.", state=s.state, words_kept=s.state != "signed_off")

    def apply(self, did: str, base_seq: int, specs: Any, key: str, auth: Auth) -> dict[str, Any]:
        with self._document(did, auth, allow_closed=True) as (tx, doc, s, grant):
            request = {"base_seq": base_seq, "ops": specs}
            done = self._replayed(tx, f"ops:{did}", key, request)
            if done:
                return done
            log = self._open_for_ops(tx, doc, s, grant, base_seq)
            try:
                parsed = check_shape(specs)
                allowed = PRACTICE_ACTORS if doc.mode == "practice" else EXAM_ACTORS
                new = propose(log, parsed, doc.mode, tx.ledger(did), self._now())
                if any(o["actor"] not in allowed for o in parsed):
                    raise forbidden("An op cannot claim to be the examiner's.", reason="actor")
            except Refusal as e:
                if s is not None and e.code == "policy_forbidden":
                    s.record_refused(doc.question_id or "", e.detail)
                raise
            return self._commit_ops(tx, doc, log, new, f"ops:{did}", key, request)

    def undo(self, did: str, base_seq: int, count: int, key: str, auth: Auth) -> dict[str, Any]:
        with self._document(did, auth, allow_closed=True) as (tx, doc, s, grant):
            request = {"base_seq": base_seq, "count": count}
            done = self._replayed(tx, f"undo:{did}", key, request)
            if done:
                return done
            log = self._open_for_ops(tx, doc, s, grant, base_seq)
            actors = PRACTICE_ACTORS if doc.mode == "practice" else EXAM_ACTORS
            new = propose_undo(log, count, actors, doc.mode, tx.ledger(did), self._now())
            return self._commit_ops(tx, doc, log, new, f"undo:{did}", key, request)

    def _open_for_ops(self, tx: Tx, doc: Document, s: ExamSession | None, grant: tokens.Grant | None, base_seq: int) -> list[dict[str, Any]]:
        if s is not None:
            why = s.closed_reason()
            if why or (grant and grant.closed):
                if s.state not in ("submitted", "signed_off"):
                    s.record_refused(doc.question_id or "", "a change to the answer")
                raise Refusal("session_closed", why or "The exam is closed.", state=s.state)
        log = tx.ops(doc.id)
        if base_seq != len(log):
            raise Refusal("stale_base", f"Your edit was based on version {base_seq}, but the document is at {len(log)}.", head_seq=len(log))
        if s is not None:
            s.other_input()
        return log

    def _commit_ops(self, tx: Tx, doc: Document, log: list[dict[str, Any]], new: list[dict[str, Any]], scope: str, key: str,
                    request: Any) -> dict[str, Any]:
        tx.append_ops(doc.id, new)
        out = {"applied_seq": len(log) + len(new), "ops": new, "citation_check": _citation_note(doc.mode)}
        tx.remember(scope, key, H(request), out)
        return out

    def verify(self, did: str, body: Any, auth: Auth) -> dict[str, Any]:
        with self._document(did, auth, ("candidate", "examiner")) as (_, doc, s, grant):
            if s is not None and grant and grant.role == "candidate" and s.state not in ("submitted", "signed_off"):
                s.record_refused(doc.question_id or "", "a content check")
            require_cap(doc.mode, "consistency_feedback", "Checking the content")
        req = parse_request(body)
        r = self.verifier.run(req)  # outside the transaction
        return {"checker": f"{VERSION}:{req['check']}", **r}

    # ---------------------------------------------------------------- exam sessions: the examiner
    def create_session(self, paper: dict[str, Any], candidate: str, auth: Auth) -> dict[str, Any]:
        self.require_secret(auth)
        signer = self.signer
        s = ExamSession.create(paper, self.clock, self.boot, candidate)
        sid, now = f"s_{secrets.token_hex(12)}", self._now()
        with self.repo.write() as tx:
            row = SessionRow(sid, s.mode, s.state, s.d)
            tx.add_session(row, now)
            self._store(tx, sid, s, s.state)
            token, exp = tokens.issue(signer, tx, session=row, role="examiner", candidate=candidate, comp=None, now=now, ttl_ms=self.ttl_ms)
            return {**self._view(tx, sid, s, "examiner"), "examiner_token": token, "expires": exp}

    def issue_token(self, sid: str, role: str, auth: Auth) -> dict[str, Any]:
        """Needs the examiner's secret, not a token: a lost or expired token can always be replaced."""
        with self._exam(sid, auth, (), by_secret=True) as (tx, s, _, row):
            if role == "candidate" and s.state in ("submitted", "signed_off"):
                raise Refusal("session_closed", "The answers have been submitted.", state=s.state)
            token, exp = tokens.issue(self.signer, tx, session=row, role=role, candidate=s.d["candidate"], comp=s.compensatory(),
                                      now=self._now(), ttl_ms=self.ttl_ms)
            return {"token": token, "role": role, "expires": exp}

    def examiner_act(self, sid: str, auth: Auth, action: str, args: dict[str, Any]) -> dict[str, Any]:
        with self._exam(sid, auth, ("examiner",)) as (tx, s, _, __):
            by = args.get("by", "")
            match action:
                case "edit_paper": s.edit_paper(args["patch"], by)
                case "add_question": s.add_question(args["question"], by)
                case "edit_question": s.edit_question(args["id"], args["patch"], by)
                case "remove_question": s.remove_question(args["id"], by)
                case "approve": s.approve_question(args["id"], by)
                case "start": s.start(by)
                case "pause": s.pause(args["reason"], by)
                case "resume": s.resume(by)
                case "extend": s.add_extra_time(args["minutes"], args["reason"], by)
                case _: raise AssertionError(action)
            return self._view_after_store(tx, sid, s)

    def sign_off(self, sid: str, by: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("examiner",)) as (tx, s, _, __):
            s.check_sign_off(by)
            rec = self._record(tx, sid, s)
            problems = audit.record_problems(rec)
            heads = [q["heads"] for q in rec["questions"]]
            if not s.sign_off(by, problems, heads, WITHHELD):
                return {"ok": False, "problems": problems}
            tx.revoke_tokens(sid, "candidate", "closed", self._now())
            receipt = {"format": audit.RECEIPT, "sessionId": sid, "mode": s.mode, "signedOffAt": s.new_entries[-1]["ts"], "by": by.strip(),
                       "sessionLog": {"count": s.d["logCount"], "head": s.d["logHead"]}, "heads": heads}
            return {"ok": True, "problems": [], "receipt": audit.signed(self.signer, receipt)}

    def session_audit(self, sid: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("examiner",)) as (tx, s, _, __):
            rec = self._record(tx, sid, s)
            started = any(e["kind"] == "start" for e in rec["session"])
            problems = audit.record_problems(rec) if started else [p for q in rec["questions"] for p in
                                                                    audit.document_problems(q["number"], s.mode, q["transcript"], q["ops"])]
            return {"state": s.state, "problems": problems, "session": rec["session"], "heads": [q["heads"] for q in rec["questions"]]}

    def bundle(self, sid: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("examiner",)) as (tx, s, _, __):
            if s.state not in ("submitted", "signed_off"):
                raise forbidden("The record can be exported only after submission.", state=s.state)
            return audit.signed(self.signer, self._record(tx, sid, s))

    def _record(self, tx: Tx, sid: str, s: ExamSession) -> dict[str, Any]:
        docs = self._docs(tx, sid, s)
        questions = []
        for q in s.d["questions"]:
            ledger, ops = tx.ledger(docs[q["id"]].id), tx.ops(docs[q["id"]].id)
            questions.append({"id": q["id"], "number": q["number"], "documentId": docs[q["id"]].id, "transcript": ledger, "ops": ops,
                              "withheld": WITHHELD, "heads": audit.question_heads(q["id"], ledger, ops)})
        return audit.make_record(sessionId=sid, mode=s.mode, state=s.state, candidate=s.d["candidate"], generatedAt=self._now(),
                                 paper=s.paper(), session=tx.session_log(sid) + s.new_entries, questions=questions)

    # ---------------------------------------------------------------- exam sessions: both roles
    def read_session(self, sid: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("candidate", "examiner")) as (tx, s, grant, _):
            return self._view_after_store(tx, sid, s, grant.role)

    def _view_after_store(self, tx: Tx, sid: str, s: ExamSession, role: str = "examiner") -> dict[str, Any]:
        was = tx.session(sid)
        assert was
        self._store(tx, sid, s, was.state)  # so that a new question already has its document
        return self._view(tx, sid, s, role)

    def _view(self, tx: Tx, sid: str, s: ExamSession, role: str) -> dict[str, Any]:
        out: dict[str, Any] = {"id": sid, "mode": s.mode, "state": s.state, "timing": s.timing(), "awaitingSubmitConfirm": s.pending_submit}
        started = s.state not in ("draft", "questions_approved")
        paper = s.paper()
        questions = paper.pop("questions")
        out["paper"] = paper
        if role == "examiner" or started:  # the candidate does not see the questions before the start
            docs = self._docs(tx, sid, s)
            ok = {q["question"]["id"]: q["approved"] for q in s.questions()}
            out["questions"] = [{**q, "document_id": docs[q["id"]].id, **({"approved": ok[q["id"]]} if role == "examiner" else {})}
                                for q in questions]
        if role == "examiner":
            out |= {"candidate": s.d["candidate"], "log": {"count": s.d["logCount"], "head": s.d["logHead"]}}
        return out

    # ---------------------------------------------------------------- the candidate
    def submit(self, sid: str, step: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("candidate",)) as (tx, s, _, __):
            docs = self._docs(tx, sid, s)
            if step == "cancel":
                return {"cancelled": s.cancel_submit(), "state": s.state}
            heads, empty = [], []
            for q in s.d["questions"]:
                ledger, ops = tx.ledger(docs[q["id"]].id), tx.ops(docs[q["id"]].id)
                heads.append(audit.question_heads(q["id"], ledger, ops))
                if not replay(ops):
                    empty.append(q["number"])
            if step == "request":
                s.request_submit(empty)
                return {"awaitingSubmitConfirm": True, "unanswered": empty, "state": s.state, "timing": s.timing()}
            s.confirm_submit(heads, WITHHELD)
            tx.revoke_tokens(sid, "candidate", "closed", self._now())
            return {"state": s.state, "heads": heads}

    def integrity(self, sid: str, kind: str, detail: str, auth: Auth) -> dict[str, Any]:
        with self._exam(sid, auth, ("candidate",)) as (_, s, __, ___):
            s.record_integrity(kind, detail)
            return {"recorded": True}

    def public_key(self) -> dict[str, Any]:
        return {"kid": self.signer.kid, "alg": "Ed25519", "public_key": b64url(self.signer.public)}
