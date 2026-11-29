"""One exam sitting: states, approvals, clock, submission. Port of web/src/core/exam/session.ts.

    draft -> questions_approved -> live <-> paused -> time_up -> submitted -> signed_off

 - The mode is fixed when the session is created. There is no operation that changes it.
 - Time comes only from the server's clock. `tick` can end the writing time; it can never submit. Only
   submit request + confirm, both by the candidate, can.
 - The session log entries are the ones the TypeScript writes, so the same events give the same hashes
   (fixtures/parity/exam.json) and a client can rebuild and verify the answer bundle from them.

The object is loaded from storage for each call. "Monotonic" time is the session's own count of elapsed
milliseconds: it advances only while this server process runs. When the server restarts it carries on from
the last stored moment, so downtime never costs the candidate time; the wall clock then disagrees with it and
the ordinary clock_drift entry records by how much.
"""
from __future__ import annotations

import copy
import math
import re
import time
import uuid
from typing import Any, Protocol

from .canonical import GENESIS, H, js_number
from .chain import seal
from .errors import Refusal, forbidden
from .policy import EXAM_MODES

STATES = ("draft", "questions_approved", "live", "paused", "time_up", "submitted", "signed_off")
MODULES = ("maths", "physics", "music", "code", "writing")
INTEGRITY = ("focus_lost", "focus_regained", "offline", "online", "input_source_changed")
DRIFT_MS = 5000
COMPENSATORY_PER_HOUR = 20
MAX_LOG = 20_000

CLOSED = {
    "draft": "The exam has not started.",
    "questions_approved": "The exam has not started.",
    "paused": "The exam is paused, so input is closed.",
    "time_up": "Time is up, so input is closed. Nothing has been submitted.",
    "submitted": "The answers have been submitted, so input is closed.",
    "signed_off": "The exam has been signed off, so input is closed.",
}
DRIFT_NOTE = ("The device clock and the exam timer disagree (clock changed, or the device slept). "
              "The timer was not adjusted.")


class Clock(Protocol):
    def wall(self) -> float: ...
    def mono(self) -> float: ...


class SystemClock:
    """`boot` tells stored monotonic readings of this process from those of an earlier one."""

    def __init__(self) -> None:
        self.boot = uuid.uuid4().hex

    def wall(self) -> float:
        return time.time_ns() // 1_000_000

    def mono(self) -> float:
        return time.monotonic_ns() // 1_000_000


def js_round(x: float) -> int:
    return math.floor(x + 0.5)


def _num(x: float) -> float | int:
    return int(x) if isinstance(x, float) and x.is_integer() else x


def default_compensatory(base: float) -> int:
    """20 minutes for each hour, in proportion, rounded up to a whole minute (in the candidate's favour)."""
    return math.ceil((base * COMPENSATORY_PER_HOUR) / 60 - 1e-9)


def compensatory_rule(base: float, override: float | None = None) -> str:
    d = default_compensatory(base)
    if override is None:
        return (f"{COMPENSATORY_PER_HOUR} minutes for every hour of the paper: {js_number(base)} minutes gives "
                f"{d} extra minutes (rounded up).")
    return (f"Set by the examiner: {js_number(override)} minutes. (The default rule of {COMPENSATORY_PER_HOUR} "
            f"minutes an hour would give {d}.)")


def question_number(s: str) -> str:
    t = re.sub(r"^(?:number|no\.?)\s+", "", s.lower()).strip()
    return re.sub(r"\s+", "", t)


def _finite(x: Any) -> bool:
    return type(x) in (int, float) and math.isfinite(x) and abs(x) <= 100_000


class ExamSession:
    """`data` is the JSON-able record the repository stores; `new_entries` are log entries not yet stored."""

    def __init__(self, data: dict[str, Any], clock: Clock, boot: str):
        self.d = data
        self.clock = clock
        self.new_entries: list[dict[str, Any]] = []
        self.new_questions: list[str] = []
        raw = clock.mono()
        if data["boot"] == boot:
            raw = max(raw, data["raw"])  # a clock that goes backwards gives no time back
            data["elapsed"] += raw - data["raw"]
        data["boot"], data["raw"] = boot, raw

    # ---------------------------------------------------------------- creation
    @classmethod
    def create(cls, paper: dict[str, Any], clock: Clock, boot: str, candidate: str = "") -> "ExamSession":
        s = cls({
            "state": "draft", "meta": None, "questions": [], "approved": {}, "candidate": candidate,
            "elapsed": 0, "boot": boot, "raw": clock.mono(), "used": 0, "runningFrom": None, "extra": [], "half": 0,
            "warned": [], "pendingSubmit": False, "drift": None, "input": None, "nextId": 0,
            "logCount": 0, "logHead": GENESIS,
        }, clock, boot)
        s.d["meta"] = s._check_meta({
            "title": paper["title"], "examiningBody": paper["examiningBody"], "mode": paper["mode"],
            "baseMinutes": paper["baseMinutes"], "override": paper.get("compensatoryMinutes")})
        s._write("created", "system", s._meta_record())
        for q in paper["questions"]:
            s._insert_question(q, "system")
        return s

    # ---------------------------------------------------------------- reading
    @property
    def state(self) -> str:
        return self.d["state"]

    @property
    def mode(self) -> str:
        return self.d["meta"]["mode"]

    @property
    def pending_submit(self) -> bool:
        return self.d["pendingSubmit"]

    def paper(self) -> dict[str, Any]:
        return {**self._meta_record(), "questions": copy.deepcopy(self.d["questions"])}

    def questions(self) -> list[dict[str, Any]]:
        return [{"question": q, "approved": self.d["approved"].get(q["id"]) == H(q)} for q in self.d["questions"]]

    def timing(self) -> dict[str, Any]:
        total = self._total()
        used = min(self._used(), total)
        m = self.d["meta"]
        return {"baseMinutes": m["baseMinutes"], "compensatoryMinutes": self.compensatory(),
                "rule": compensatory_rule(m["baseMinutes"], m["override"]), "extra": copy.deepcopy(self.d["extra"]),
                "totalMs": total, "usedMs": used, "remainingMs": total - used, "running": self.state == "live"}

    def closed_reason(self) -> str | None:
        return None if self.state == "live" else CLOSED[self.state]

    def compensatory(self) -> float:
        o = self.d["meta"]["override"]
        return default_compensatory(self.d["meta"]["baseMinutes"]) if o is None else o

    # ---------------------------------------------------------------- examiner: the paper
    def edit_paper(self, patch: dict[str, Any], by: str) -> None:
        self._examiner(by)
        self._require(("draft", "questions_approved"), "change the paper")
        if "mode" in patch:
            raise forbidden("The mode is fixed when the session is created.")
        m = dict(self.d["meta"])
        for k in ("title", "examiningBody", "baseMinutes"):
            if k in patch:
                m[k] = patch[k]
        if "compensatoryMinutes" in patch:
            m["override"] = patch["compensatoryMinutes"]
        self.d["meta"] = self._check_meta(m)
        self._write("paper_edited", "examiner", self._meta_record(), by)

    def add_question(self, q: dict[str, Any], by: str) -> dict[str, Any]:
        self._examiner(by)
        self._require(("draft", "questions_approved"), "add a question")
        out = self._insert_question(q, "examiner", by)
        self._recompute(by)
        return out

    def edit_question(self, qid: str, patch: dict[str, Any], by: str) -> dict[str, Any]:
        """Editing a question always revokes its approval."""
        self._examiner(by)
        self._require(("draft", "questions_approved"), "edit a question")
        i = self._index(qid)
        known = {k: v for k, v in patch.items() if k in ("number", "text", "marks", "module") and v is not None}
        q = self._check_question({**self.d["questions"][i], **known}, qid)
        had = self.d["approved"].pop(qid, None) is not None
        self.d["questions"][i] = q
        self._write("question_edited", "examiner", {"question": q, "approvalRevoked": had}, by)
        self._recompute(by)
        return q

    def remove_question(self, qid: str, by: str) -> None:
        self._examiner(by)
        self._require(("draft", "questions_approved"), "remove a question")
        q = self.d["questions"].pop(self._index(qid))
        self.d["approved"].pop(qid, None)
        self._write("question_removed", "examiner", {"question": q}, by)
        self._recompute(by)

    def approve_question(self, qid: str, by: str) -> None:
        self._examiner(by)
        self._require(("draft",), "approve a question")
        q = self.d["questions"][self._index(qid)]
        self.d["approved"][qid] = H(q)
        self._write("question_approved", "examiner", {"id": qid, "number": q["number"], "hash": H(q)}, by)
        self._recompute(by)

    # ---------------------------------------------------------------- examiner: the sitting
    def start(self, by: str) -> None:
        self._examiner(by)
        self._require(("questions_approved",), "start before every question is approved")
        if not self.d["questions"] or not all(q["approved"] for q in self.questions()):
            raise forbidden("The exam cannot start until every question is approved.")
        self.d["half"] = self._total() / 2
        self.d["runningFrom"] = self.d["elapsed"]
        self.d["drift"] = {"wall": self.clock.wall(), "mono": self.d["elapsed"]}
        self.d["state"] = "live"
        self._write("start", "examiner", {"paper": self.paper(), "question": self.d["questions"][0]["id"]}, by)

    def pause(self, reason: str, by: str) -> None:
        self._examiner(by)
        self._require(("live",), "pause")
        self._stop()
        self.d["state"] = "paused"
        self._drop_pending("paused")
        self._write("pause", "examiner", {"reason": reason, "remainingMs": self._remaining()}, by)

    def resume(self, by: str) -> None:
        self._examiner(by)
        self._require(("paused",), "resume")
        self._start_clock()
        self._write("resume", "examiner", {"remainingMs": self._remaining()}, by)

    def add_extra_time(self, minutes: float, reason: str, by: str) -> None:
        self._examiner(by)
        self._require(("live", "paused", "time_up"), "add extra time")
        if not _finite(minutes) or minutes <= 0:
            raise forbidden("Extra time must be more than zero minutes.")
        if not reason or not reason.strip():
            raise forbidden("Extra time needs a reason.")
        was = self.state
        self.d["extra"].append({"minutes": minutes, "reason": reason.strip(), "by": by.strip()})
        if was == "time_up":
            self._start_clock()
        left = self._remaining()
        self.d["warned"] = [k for k in self.d["warned"] if k == "half" or left <= int(k) * 60000]
        self._write("extra_time", "examiner",
                    {"minutes": minutes, "reason": reason.strip(), "from": was, "remainingMs": left}, by)

    def sign_off(self, by: str, problems: list[str], heads: list[dict[str, Any]], withheld: list[Any]) -> bool:
        """Only after submission, and only if every chain verifies. A failure is reported, never repaired."""
        self.check_sign_off(by)
        if problems:
            self._write("sign_off_refused", "examiner", {"problems": problems}, by)
            return False
        self.d["state"] = "signed_off"
        self._write("sign_off", "examiner", {"heads": heads, "withheld": withheld}, by)
        return True

    def check_sign_off(self, by: str) -> None:
        self._examiner(by)
        self._require(("submitted",), "sign off")

    # ---------------------------------------------------------------- candidate
    def request_submit(self, unanswered: list[str]) -> None:
        self._require(("live", "time_up"), "submit")
        self.d["pendingSubmit"] = True
        self._write("submit_requested", "candidate", {"state": self.state, "unanswered": unanswered})

    def confirm_submit(self, heads: list[dict[str, Any]], withheld: list[Any]) -> None:
        self._require(("live", "time_up"), "submit")
        if not self.pending_submit:
            raise forbidden("Nothing was submitted. Say “submit” first, then “confirm submit”.")
        self._stop()
        self.d["pendingSubmit"] = False
        self.d["state"] = "submitted"
        self._write("submit", "candidate", {"heads": heads, "withheld": withheld})

    def cancel_submit(self) -> bool:
        if not self.pending_submit:
            return False
        self._drop_pending("cancelled")
        return True

    def other_input(self) -> None:
        """Any other input cancels a half-made submission, so a later confirm cannot mean two things."""
        self._drop_pending("other input")

    def note_input(self, layer: str, source: str) -> None:
        now = f"{layer}: {source}"
        if now != self.d["input"]:
            self._write("input_source_changed", "system", {"from": self.d["input"], "to": now})
            self.d["input"] = now

    def record_integrity(self, kind: str, detail: str = "") -> None:
        if kind not in INTEGRITY:
            raise forbidden("Unknown integrity event.")
        self._write(kind, "system", {"detail": detail, "state": self.state})

    def record_refused_words(self, question: str, text: str, channel: str, layer: str, source: str) -> None:
        """Never lose words: refused dictation is kept in the session log, outside the answer."""
        early = self.state in ("draft", "questions_approved")
        self._write("early_attempt" if early else "late_attempt", "candidate", {
            "question": question, "text": text, "channel": channel, "layer": layer, "source": source,
            "state": self.state, "note": "Refused. Not part of the answer."})

    def record_refused(self, question: str, what: str) -> None:
        self._write("refused", "candidate", {"question": question, "what": what[:200], "state": self.state})

    # ---------------------------------------------------------------- time
    def tick(self) -> None:
        d = self.d
        if d["drift"] and self.state != "signed_off":
            wall = self.clock.wall()
            off = wall - d["drift"]["wall"] - (d["elapsed"] - d["drift"]["mono"])
            if abs(off) > DRIFT_MS:
                d["drift"] = {"wall": wall, "mono": d["elapsed"]}
                self._write("clock_drift", "system", {"byMs": js_round(off), "note": DRIFT_NOTE})
        if self.state != "live":
            return
        left = self._remaining()
        if left <= 0:
            self._stop()
            d["used"] = self._total()
            d["state"] = "time_up"
            self._drop_pending("time up")
            self._write("time_up", "system", {"submitted": False})
            return
        marks = [(str(m), m * 60000) for m in (10, 5, 1)] + [("half", d["half"])]
        due = [k for k, ms in marks if left <= ms and (k == "half" or ms < self._total()) and k not in d["warned"]]
        if due:
            d["warned"] += due
            self._write("time_warning", "system", {"thresholds": due, "remainingMs": left})

    # ---------------------------------------------------------------- inside
    def _check_meta(self, m: dict[str, Any]) -> dict[str, Any]:
        if m["mode"] not in EXAM_MODES:
            raise forbidden("An exam runs in scribe or assessment mode only.")
        if not _finite(m["baseMinutes"]) or m["baseMinutes"] <= 0:
            raise forbidden("The base time must be more than zero minutes.")
        if m["override"] is not None and (not _finite(m["override"]) or m["override"] < 0):
            raise forbidden("Compensatory time cannot be negative.")
        if not m["title"].strip():
            raise forbidden("The paper needs a title.")
        return m

    def _meta_record(self) -> dict[str, Any]:
        m = self.d["meta"]
        return {"title": m["title"], "examiningBody": m["examiningBody"], "mode": m["mode"],
                "baseMinutes": m["baseMinutes"], "compensatoryMinutes": self.compensatory(),
                "compensatoryRule": compensatory_rule(m["baseMinutes"], m["override"])}

    def _check_question(self, q: dict[str, Any], qid: str) -> dict[str, Any]:
        number = (q["number"] if q.get("number") is not None else str(len(self.d["questions"]) + 1)).strip()
        if not number or not (q.get("text") or "").strip():
            raise forbidden("A question needs a number and text.")
        if q["module"] not in MODULES:
            raise forbidden(f'There is no subject module "{q["module"]}".')
        marks = q.get("marks")
        if marks is not None and (not _finite(marks) or marks < 0):
            raise forbidden("Marks cannot be negative.")
        if any(x["id"] != qid and question_number(x["number"]) == question_number(number) for x in self.d["questions"]):
            raise forbidden(f"There is already a question {number}.")
        return {"id": qid, "number": number, "text": q["text"], **({} if marks is None else {"marks": marks}),
                "module": q["module"]}

    def _insert_question(self, q: dict[str, Any], actor: str, by: str | None = None) -> dict[str, Any]:
        while True:  # ids are the server's: a removed question's id is never used again
            self.d["nextId"] += 1
            qid = f"q{self.d['nextId']}"
            if all(x["id"] != qid for x in self.d["questions"]):
                break
        out = self._check_question(q, qid)
        self.d["questions"].append(out)
        self.new_questions.append(qid)
        self._write("question_added", actor, {"question": out}, by)
        return out

    def _recompute(self, by: str) -> None:
        all_ok = bool(self.d["questions"]) and all(q["approved"] for q in self.questions())
        was = self.state
        self.d["state"] = "questions_approved" if all_ok else "draft"
        if all_ok and was != "questions_approved":
            self._write("all_approved", "examiner", {"count": len(self.d["questions"])}, by)

    def _index(self, qid: str) -> int:
        for i, q in enumerate(self.d["questions"]):
            if q["id"] == qid:
                return i
        raise Refusal("ambiguous_reference", f"There is no question with id {qid}.")

    def _examiner(self, by: str) -> None:
        if not by or not by.strip():
            raise forbidden("An examiner action needs the examiner’s name.")

    def _require(self, states: tuple[str, ...], what: str) -> None:
        if self.state in states:
            return
        code = "session_closed" if self.state in ("submitted", "signed_off") else "policy_forbidden"
        raise Refusal(code, f"You cannot {what} now ({self.state.replace('_', ' ', 1)}).", state=self.state)

    def _total(self) -> float:
        return _num((self.d["meta"]["baseMinutes"] + self.compensatory() + sum(x["minutes"] for x in self.d["extra"])) * 60000)

    def _used(self) -> float:
        since = self.d["runningFrom"]
        return self.d["used"] + (0 if since is None else self.d["elapsed"] - since)

    def _remaining(self) -> float:
        return _num(self._total() - self._used())

    def _stop(self) -> None:
        self.d["used"] = min(self._used(), self._total())
        self.d["runningFrom"] = None

    def _start_clock(self) -> None:
        self.d["runningFrom"] = self.d["elapsed"]
        self.d["state"] = "live"

    def _drop_pending(self, why: str) -> None:
        if self.pending_submit:
            self.d["pendingSubmit"] = False
            self._write("submit_cancelled", "candidate", {"why": why})

    def _write(self, kind: str, actor: str, data: dict[str, Any], by: str | None = None) -> None:
        if self.d["logCount"] >= MAX_LOG and kind in ("early_attempt", "late_attempt", "refused", *INTEGRITY):
            raise Refusal("payload_too_large", "The session log is full.")  # never blocks timing or submission
        e: dict[str, Any] = {"ts": self.clock.wall(), "elapsed": js_round(self.d["elapsed"]), "actor": actor}
        if by is not None:
            e["by"] = by.strip()
        e |= {"kind": kind, "data": copy.deepcopy(data), "seq": self.d["logCount"] + 1, "prevHash": self.d["logHead"]}
        e = seal(e)
        self.d["logCount"], self.d["logHead"] = e["seq"], e["hash"]
        self.new_entries.append(e)
