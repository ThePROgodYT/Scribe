"""Port of web/src/core/air/canonical.ts and sha256.ts, byte-identical (fixtures/parity/canonical.json).

Python values stand for JSON values: dict, list, str, bool, int, float, None, and UNDEFINED for a JS
`undefined`. Strings may hold lone surrogates (JSON allows "\\ud83d"); JavaScript's JSON.stringify escapes
those, so the canonical text is always valid UTF-8.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

GENESIS = "0" * 64
MAX_SAFE = 2 ** 53 - 1
MAX_DEPTH = 256  # what storage can read back
MAX_REQUEST_DEPTH = 128  # lower, because stored records wrap what was sent


class _Undefined:
    def __repr__(self) -> str:
        return "undefined"


UNDEFINED = _Undefined()


class JsonError(ValueError):
    """The text is not JSON we accept. The message never quotes the input."""


def js_number(x: int | float) -> str:
    """Number::toString as JSON.stringify applies it (non-finite becomes null, -0 becomes 0)."""
    try:
        v = float(x)
    except OverflowError:
        return "null"
    if not math.isfinite(v):
        return "null"
    if v == 0:
        return "0"
    sign = "-" if v < 0 else ""
    # repr is the shortest text that round-trips, which is also what ECMAScript prints
    mant, _, exp = repr(abs(v)).partition("e")
    whole, _, frac = mant.partition(".")
    digits = whole + frac
    point = len(whole) + (int(exp) if exp else 0)
    stripped = digits.lstrip("0")
    point -= len(digits) - len(stripped)
    digits = stripped.rstrip("0")
    k, n = len(digits), point
    if k <= n <= 21:
        body = digits + "0" * (n - k)
    elif 0 < n <= 21:
        body = f"{digits[:n]}.{digits[n:]}"
    elif -6 < n <= 0:
        body = "0." + "0" * -n + digits
    else:
        e = n - 1
        mantissa = digits if k == 1 else f"{digits[0]}.{digits[1:]}"
        body = f"{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"
    return sign + body


_ESC = {'"': '\\"', "\\": "\\\\", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t"}
_NEEDS = re.compile("[\"\\\\\x00-\x1f\ud800-\udfff]")
_SURROGATE = re.compile("[\ud800-\udfff]")


def utf16(s: str) -> bytes:
    return s.encode("utf-16-be", "surrogatepass")


def utf16_len(s: str) -> int:
    """`s.length` in JavaScript."""
    return len(utf16(s)) // 2


def _join_pairs(s: str) -> str:
    """Two halves of a pair are one character."""
    return utf16(s).decode("utf-16-be", "surrogatepass") if _SURROGATE.search(s) else s


def js_string(s: str) -> str:
    return '"' + _NEEDS.sub(lambda m: _ESC.get(m[0]) or f"\\u{ord(m[0]):04x}", _join_pairs(s)) + '"'


def canonical(x: Any) -> str:
    if x is None or x is UNDEFINED:
        return "null"
    if x is True:
        return "true"
    if x is False:
        return "false"
    if isinstance(x, str):
        return js_string(x)
    if isinstance(x, (int, float)):
        return js_number(x)
    if isinstance(x, (list, tuple)):
        return "[" + ",".join(canonical(v) for v in x) + "]"
    if isinstance(x, dict):
        keys = sorted((k for k in x if x[k] is not UNDEFINED), key=utf16)
        return "{" + ",".join(f"{js_string(k)}:{canonical(x[k])}" for k in keys) + "}"
    raise TypeError(f"not a JSON value: {type(x).__name__}")


def stringify_ordered(pairs: list[tuple[str, Any]]) -> str:
    """JSON.stringify of a flat object literal: keys in the given order."""
    return "{" + ",".join(f"{js_string(k)}:{canonical(v)}" for k, v in pairs) + "}"


def sha256_hex(text: str) -> str:
    """TextEncoder turns a lone surrogate into U+FFFD."""
    if _SURROGATE.search(text):
        text = _SURROGATE.sub("�", _join_pairs(text))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def H(x: Any) -> str:
    return sha256_hex(canonical(x))


# --- reading JSON the way JavaScript reads it -----------------------------------------------------

def _int(s: str) -> int | float:
    if len(s) > 400:
        raise JsonError("a number is too large")
    v = int(s)
    if abs(v) <= MAX_SAFE:
        return v
    try:
        return float(v)
    except OverflowError:
        raise JsonError("a number is too large") from None


def _float(s: str) -> float:
    v = float(s)
    if not math.isfinite(v):
        raise JsonError("a number is too large")
    return v


def _constant(_: str) -> Any:
    raise JsonError("NaN and Infinity are not JSON")


def depth_ok(x: Any, limit: int) -> bool:
    level = [x]
    for _ in range(limit):
        level = [c for v in level if isinstance(v, (dict, list)) for c in (v.values() if isinstance(v, dict) else v)]
        if not level:
            return True
    return False


def _pairs(items: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in items:
        k = _join_pairs(k)
        if k in out:
            raise JsonError("an object has a duplicate key")  # two readers could disagree about which one counts
        out[k] = v
    return out


def loads(text: str | bytes, depth: int = MAX_DEPTH) -> Any:
    """Strict JSON: doubles for every number, no NaN, no duplicate keys, bounded depth."""
    try:
        if isinstance(text, bytes):
            text = text.decode("utf-8")
        x = json.loads(text, parse_int=_int, parse_float=_float, parse_constant=_constant, object_pairs_hook=_pairs)
    except JsonError:
        raise
    except RecursionError:
        raise JsonError("JSON is nested too deeply") from None
    except ValueError:
        raise JsonError("the body is not valid JSON") from None
    if not depth_ok(x, depth):
        raise JsonError("JSON is nested too deeply")
    return x


def dumps_ascii(x: Any) -> str:
    """For responses and storage: the canonical text in ASCII, so lone surrogates survive."""
    return re.sub("[^\x00-\x7e]", lambda m: json.dumps(m[0])[1:-1], canonical(x))
