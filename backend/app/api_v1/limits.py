"""How often: a bucket of calls for each kind of work, per user and per client address. In the memory of this process.

That is enough for the one process this service is (backend/README.md): nothing of it is written anywhere, a restart forgets it, and a
second process would allow everything once more. The address is the one of the connection; no header is believed, so behind a proxy all
users share one, and only the limits per user tell them apart.
"""
from __future__ import annotations

import ipaddress
import math
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass

from .errors import ApiError


@dataclass(frozen=True)
class Rule:
    calls: int  # of one user, or without a user of one address
    seconds: int
    from_one_address: int


RULES = {
    "sign_in": Rule(20, 60, 20),
    "edit": Rule(240, 60, 960),
    "words": Rule(60, 60, 240),
    "compile": Rule(40, 60, 160),  # everything that starts the worker
    "export": Rule(10, 60, 40),
    "ai": Rule(5, 60, 20),
    "practice": Rule(60, 60, 240),  # what is kept in the knowledge graph
    "data": Rule(6, 600, 24),
    "close": Rule(5, 600, 20),
    "join": Rule(10, 600, 40),  # a code has 80 random bits
    "exam": Rule(240, 60, 960),
    "exam_words": Rule(60, 60, 600),  # a class may sit behind one address
}
_DOC = "/api/v1/documents/{doc}"
KINDS = {
    ("POST", "/api/v1/auth/dev/sign-in"): "sign_in",
    ("POST", f"{_DOC}/words"): "words",
    **{("POST", f"{_DOC}/{p}"): "compile" for p in ("compile", "validate", "polish", "objects/{obj}/edit", "objects/{obj}/answer", "transformations/{tid}/decision", "defence")},
    ("POST", "/api/v1/defence/{session}/answers"): "compile",
    ("POST", f"{_DOC}/objects/{{obj}}/ai"): "ai",
    ("POST", f"{_DOC}/export"): "export",
    ("GET", "/api/v1/me/data"): "data",
    ("GET", "/api/v1/me/knowledge/export"): "data",
    ("POST", "/api/v1/me/close"): "close",
    ("POST", "/api/v1/exams/join"): "join",
    ("POST", "/api/v1/exams/{exam}/questions/{question}/words"): "exam_words",
}
FREE = {("POST", "/api/v1/me/knowledge/consent")}  # a no is taken however often it is said


def kind_of(method: str, path: str) -> str | None:
    if method == "GET" or (method, path) in FREE:
        return KINDS.get((method, path))
    return KINDS.get((method, path)) or ("practice" if path.startswith(("/api/v1/me/knowledge", "/api/v1/defence")) else "exam" if path.startswith("/api/v1/exams") else "edit")


def address(host: str | None) -> str:
    """An IPv6 network counts as one address: its owner has 2^64 of them."""
    try:
        ip = ipaddress.ip_address((host or "").partition("%")[0])
    except ValueError:
        return host or "unknown"
    if ip.version == 6:
        return str(ip.ipv4_mapped or ipaddress.ip_network((ip, 64), strict=False).network_address)
    return str(ip)


class Limiter:
    def __init__(self, rules: dict[str, Rule] = RULES, clock: Callable[[], float] = time.monotonic, most: int = 20_000):
        self._rules, self._clock, self._most = rules, clock, most
        self._users: OrderedDict[tuple[str, str], tuple[float, float]] = OrderedDict()  # (kind, who) -> calls left, and when that was
        self._addresses: OrderedDict[tuple[str, str], tuple[float, float]] = OrderedDict()  # apart, so that many addresses push out no user
        self._lock = threading.Lock()

    def check(self, method: str, path: str, user: str | None, host: str | None) -> None:
        kind = kind_of(method, path)
        wait = self.take(kind, user, host) if kind else 0
        if wait:
            raise ApiError("rate_limited", f"Too many calls of this kind. Wait {wait} seconds; nothing was stored.", {"Retry-After": str(wait)}, kind=kind, retry_after=wait)

    def take(self, kind: str, user: str | None, host: str | None) -> int:
        """Takes one call, or says how many seconds until there is one again. A refused call takes nothing."""
        rule, now = self._rules[kind], self._clock()
        asked = [(self._addresses, (kind, address(host)), rule.from_one_address)]
        if user is not None:
            asked.append((self._users, (kind, user), rule.calls))
        with self._lock:
            left = []
            for table, key, calls in asked:
                n, at = table.get(key, (calls, now))
                left.append(min(calls, n + max(0, now - at) * calls / rule.seconds))
            wait = max((1 - n) * rule.seconds / calls for n, (_, _, calls) in zip(left, asked, strict=True))
            if wait > 1e-9:
                return max(1, math.ceil(wait))
            for n, (table, key, _) in zip(left, asked, strict=True):
                table[key] = (n - 1, now)
                table.move_to_end(key)
                while len(table) > self._most:
                    table.popitem(last=False)
        return 0
