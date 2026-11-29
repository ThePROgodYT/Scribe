"""Runs checks in killable worker processes with a hard time budget.

The budget counts from handing the request to a ready worker until its answer arrives. When it runs out the
worker is killed and the verdict is Unchecked (checker_timeout), never a pass. A worker that dies is Unchecked too.
"""
from __future__ import annotations

import atexit
import json
import queue
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

from ..tools import clean_env
from .errors import Refusal, invalid
from .mathast import BadAst, check_ast, check_units, is_variable

BUDGET_MS = 2000
START_S = 60.0
VERDICTS = ("verified", "consistent", "unchecked", "conflict")
VERSION = "sympy@1"


class _Worker:
    def __init__(self) -> None:
        self.p = subprocess.Popen([sys.executable, "-I", str(Path(__file__).with_name("verify_worker.py"))],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  env=clean_env(), cwd=Path(__file__).parent)
        self.lines: queue.Queue[bytes | None] = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()
        self.ready = False
        self.pid = 0

    def _read(self) -> None:
        assert self.p.stdout
        for line in self.p.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def wait_ready(self) -> bool:
        if not self.ready:
            try:
                line = self.lines.get(timeout=START_S)
                self.pid = json.loads(line)["pid"] if line else 0  # not p.pid: a Windows venv starts Python through a launcher
                self.ready = line is not None
            except queue.Empty:
                pass
        return self.ready

    def ask(self, req: dict[str, Any], seconds: float) -> dict[str, Any] | None:
        """None: the worker died. Raises queue.Empty on timeout."""
        try:
            assert self.p.stdin
            self.p.stdin.write(json.dumps(req).encode() + b"\n")
            self.p.stdin.flush()
        except OSError:
            return None
        line = self.lines.get(timeout=seconds)
        return None if line is None else json.loads(line)

    def kill(self) -> None:
        self.p.kill()
        try:
            self.p.wait(5)
        except subprocess.TimeoutExpired:
            pass


class Verifier:
    def __init__(self, budget_ms: int = BUDGET_MS, size: int = 2):
        self.budget_ms = max(1, min(budget_ms, BUDGET_MS))  # configuration can only tighten it
        self._slots: queue.LifoQueue[_Worker | None] = queue.LifoQueue()
        for _ in range(size):
            self._slots.put(None)
        self._live: set[_Worker] = set()
        self._closed = False
        atexit.register(self.close)

    def close(self) -> None:
        self._closed = True
        for w in list(self._live):
            w.kill()
        self._live.clear()

    def run(self, req: dict[str, Any]) -> dict[str, Any]:
        """`req` must already have been checked by `parse_request`."""
        try:
            w = self._slots.get(timeout=5)
        except queue.Empty:
            raise Refusal("busy", "The checkers are busy; retry shortly.") from None
        keep: _Worker | None = None
        try:
            if w is None or w.p.poll() is not None:
                if w is not None:
                    self._live.discard(w)
                if self._closed:
                    raise Refusal("busy", "The checkers are stopped.")
                w = _Worker()
                self._live.add(w)
            if not w.wait_ready():
                self._drop(w)
                raise Refusal("busy", "The checker could not be started.")
            try:
                r = w.ask(req, self.budget_ms / 1000)
            except queue.Empty:
                self._drop(w)
                return {"verdict": "unchecked", "method": "none", "code": "checker_timeout", "assumptions": [],
                        "detail": f"The check did not finish within {self.budget_ms / 1000:g} seconds, so nothing is claimed."}
            if r is None or r.get("verdict") not in VERDICTS:
                self._drop(w)
                return {"verdict": "unchecked", "method": "none", "assumptions": [], "detail": "The check could not be completed."}
            keep = w
            return r
        finally:
            self._slots.put(keep)

    def _drop(self, w: _Worker) -> None:
        self._live.discard(w)
        w.kill()


def parse_request(body: Any) -> dict[str, Any]:
    """Shape and limits. Raises validation_error; nothing is quoted back."""
    need = {"derivative_equals_integrand": {"result", "integrand", "variable"}, "equivalent": {"a", "b"},
            "dimensions": {"expr", "units"}}
    if not isinstance(body, dict) or not isinstance(body.get("check"), str) or body["check"] not in need:
        raise invalid(f"check must be one of: {', '.join(need)}")
    check = body["check"]
    if body.keys() != need[check] | {"check"}:
        raise invalid(f"{check} takes exactly: {', '.join(sorted(need[check]))}")
    out = dict(body)
    try:
        if check == "derivative_equals_integrand":
            if not is_variable(body["variable"]):
                raise BadAst("the variable name is not allowed")
            check_ast(body["result"], allow_eq=False)
            check_ast(body["integrand"], allow_eq=False)
        elif check == "equivalent":
            check_ast(body["a"], allow_eq=True)
            check_ast(body["b"], allow_eq=True)
            if (body["a"]["k"] == "eq") != (body["b"]["k"] == "eq"):
                raise BadAst("an equation cannot be compared with an expression")
        else:
            check_ast(body["expr"], allow_eq=True)
            out["units"] = {k: [str(x) for x in v] for k, v in check_units(body["units"]).items()}
    except BadAst as e:
        raise invalid(str(e)) from None
    return out
