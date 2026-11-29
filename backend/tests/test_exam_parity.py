"""The exam clock and session log against scenarios run by the TypeScript ExamSession, hash for hash."""
from __future__ import annotations

import copy

import pytest

from app.trust import chain
from app.trust.canonical import GENESIS, canonical, loads
from app.trust.errors import Refusal
from app.trust.exam import ExamSession, compensatory_rule, default_compensatory

from .test_parity import fixture


class FakeClock:
    def __init__(self, mono=5000, wall=1_800_000_000_000):
        self.m, self.w = mono, wall

    def mono(self):
        return self.m

    def wall(self):
        return self.w


def test_compensatory_rule():
    for c in fixture("exam")["comp"]:
        assert default_compensatory(c["minutes"]) == c["extra"]
        assert compensatory_rule(c["minutes"]) == c["rule"]
        assert compensatory_rule(c["minutes"], 7) == c["override"]


def _call(s: ExamSession, name: str, args: list, heads: list) -> bool | None:
    match name:
        case "start": s.start(*args)
        case "approveQuestion": s.approve_question(*args)
        case "editQuestion": s.edit_question(*args)
        case "addQuestion": s.add_question(*args)
        case "removeQuestion": s.remove_question(*args)
        case "editPaper": s.edit_paper(*args)
        case "pause": s.pause(*args)
        case "resume": s.resume(*args)
        case "addExtraTime": s.add_extra_time(*args)
        case "recordIntegrity": s.record_integrity(*args)
        case "requestSubmit": s.request_submit([q["question"]["number"] for q in s.questions()])
        case "confirmSubmit": s.confirm_submit(heads, [])
        case "cancelSubmit": s.cancel_submit()
        case "signOff": s.sign_off(*args, [], heads, [])
        case "tick": pass
        case _: raise AssertionError(name)


@pytest.mark.parametrize("sc", fixture("exam")["scenarios"], ids=lambda s: s["name"][:40])
@pytest.mark.parametrize("reload_each_step", [False, True])
def test_scenarios_match_hash_for_hash(sc, reload_each_step):
    clock = FakeClock()
    s = ExamSession.create(sc["paper"], clock, "boot")
    log = list(s.new_entries)
    s.new_entries.clear()
    for step, want in zip(sc["steps"], sc["trace"]):
        clock.m += step.get("wait", 0)
        clock.w += step.get("wait", 0) + step.get("jump", 0)
        data = loads(canonical(s.d)) if reload_each_step else s.d  # as if read back from storage
        s = ExamSession(data, clock, "boot")
        s.tick()
        err = None
        heads = [{"id": q["question"]["id"], "ledgerCount": 0, "ledgerHead": GENESIS, "opCount": 0, "opHead": GENESIS}
                 for q in s.questions()]
        try:
            if "do" in step:
                _call(s, step["do"], copy.deepcopy(step.get("args", [])), heads)
        except Refusal as e:
            err = f"{e.code}: {e.detail}"
        s.tick()
        log += s.new_entries
        t = s.timing()
        got = {"state": s.state, "totalMs": t["totalMs"], "usedMs": t["usedMs"], "remainingMs": t["remainingMs"],
               "running": t["running"], "pending": s.pending_submit, "error": err, "entries": len(log)}
        assert got == want, step
    assert [canonical(e) for e in log] == [canonical(e) for e in sc["log"]]
    assert chain.session_log_fault(log, s.d["logHead"]) is None


def _live(clock, **over):
    paper = {"title": "T", "examiningBody": "B", "mode": "scribe", "baseMinutes": 60, "questions": [{"text": "A", "module": "maths"}], **over}
    s = ExamSession.create(paper, clock, "one")
    s.approve_question("q1", "Ms Rao")
    s.start("Ms Rao")
    return s


def test_restart_does_not_cost_the_candidate_time_and_is_recorded():
    clock = FakeClock()
    s = _live(clock)
    clock.m += 60_000
    clock.w += 60_000
    s = ExamSession(s.d, clock, "one")
    s.tick()
    clock.m, clock.w = 3, clock.w + 600_000  # a new process: monotonic restarts, ten minutes passed
    s = ExamSession(loads(canonical(s.d)), clock, "two")
    s.tick()
    assert s.timing()["usedMs"] == 60_000
    drift = [e for e in s.new_entries if e["kind"] == "clock_drift"]
    assert drift[0]["data"]["byMs"] == 600_000
    clock.m += 1000
    clock.w += 1000
    s = ExamSession(s.d, clock, "two")
    assert s.timing()["usedMs"] == 61_000


def test_a_clock_that_runs_backwards_gives_no_time_back():
    clock = FakeClock()
    s = _live(clock)
    clock.m += 1000
    s = ExamSession(s.d, clock, "one")
    clock.m -= 900
    s = ExamSession(s.d, clock, "one")
    assert s.timing()["usedMs"] == 1000
    clock.m += 950
    s = ExamSession(s.d, clock, "one")
    assert s.timing()["usedMs"] == 1050  # and catching up is not counted twice


def test_time_never_submits():
    clock = FakeClock()
    s = _live(clock)
    s.request_submit([])
    clock.m += 10 ** 9
    s = ExamSession(s.d, clock, "one")
    for _ in range(3):
        s.tick()
    assert s.state == "time_up" and not s.pending_submit
    assert not any(e["kind"] == "submit" for e in s.new_entries)


def test_mode_cannot_be_edited():
    s = ExamSession.create({"title": "T", "examiningBody": "", "mode": "scribe", "baseMinutes": 5, "questions": []}, FakeClock(), "b")
    with pytest.raises(Refusal) as e:
        s.edit_paper({"mode": "assessment"}, "Ms Rao")
    assert e.value.code == "policy_forbidden"
    with pytest.raises(Refusal):
        ExamSession.create({"title": "T", "examiningBody": "", "mode": "practice", "baseMinutes": 5, "questions": []}, FakeClock(), "b")


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), -1, 0, True, "5", None, 10 ** 9])
def test_bad_minutes_are_refused(bad):
    s = _live(FakeClock())
    with pytest.raises(Refusal):
        s.add_extra_time(bad, "r", "x")
    with pytest.raises(Refusal):
        ExamSession.create({"title": "T", "examiningBody": "", "mode": "scribe", "baseMinutes": bad, "questions": []}, FakeClock(), "b")
