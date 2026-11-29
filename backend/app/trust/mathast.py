"""The maths AST a client may send (web/src/core/math/ast.ts), checked before anything computes with it.

Plain data in, plain data out: no strings are ever parsed as expressions. Every limit here exists so that a
small request cannot become a large computation; the worker's time and memory limits are the second line.
"""
from __future__ import annotations

import re
from fractions import Fraction
from typing import Any

MAX_NODES = 400
MAX_DEPTH = 40
MAX_ARGS = 100
MAX_EXPONENT = 100
MAX_DEGREE = 400
MAX_BITS = 2048
MAX_ABS = 1e15
MIN_ABS = 1e-15

FNS = ("sin", "cos", "tan", "ln", "log", "sqrt")
NAME = re.compile(r"[A-Za-zͰ-Ͽ][A-Za-z0-9_Ͱ-Ͽ]{0,31}")
_SHAPE: dict[str, set[str]] = {
    "num": {"v"}, "sym": {"name"}, "add": {"args"}, "mul": {"args"}, "neg": {"arg"}, "div": {"num", "den"},
    "pow": {"base", "exp"}, "fn": {"name", "arg"}, "int": {"body", "v"}, "deriv": {"body", "v"}, "eq": {"lhs", "rhs"},
}
_CHILDREN = {"neg": ("arg",), "div": ("num", "den"), "pow": ("base", "exp"), "fn": ("arg",), "int": ("body",),
             "deriv": ("body",), "eq": ("lhs", "rhs")}


class BadAst(ValueError):
    """Says what is wrong and never quotes the content."""


def is_name(x: Any) -> bool:
    return isinstance(x, str) and NAME.fullmatch(x) is not None


def is_variable(x: Any) -> bool:
    return is_name(x) and x not in ("e", "pi")


def children(n: dict[str, Any]) -> list[dict[str, Any]]:
    if n["k"] in ("add", "mul"):
        return n["args"]
    return [n[c] for c in _CHILDREN.get(n["k"], ())]


def to_fraction(v: int | float) -> Fraction:
    """The decimal as written: 0.1 is one tenth, not the nearest double."""
    return Fraction(repr(v))


def check_ast(root: Any, *, allow_eq: bool) -> None:
    order: list[dict[str, Any]] = []
    stack: list[tuple[Any, int]] = [(root, 1)]
    while stack:
        n, depth = stack.pop()
        if depth > MAX_DEPTH:
            raise BadAst("the expression is nested too deeply")
        if len(order) >= MAX_NODES:
            raise BadAst("the expression is too large")
        _check_node(n)
        if n["k"] == "eq" and not (allow_eq and depth == 1):
            raise BadAst("an equation is not allowed here")
        order.append(n)
        stack += [(c, depth + 1) for c in children(n)]
    const: dict[int, Fraction | None] = {}
    degree: dict[int, float] = {}
    for n in reversed(order):  # children first
        const[id(n)] = _const(n, const)
        degree[id(n)] = _degree(n, degree, const)
        if degree[id(n)] > MAX_DEGREE:
            raise BadAst("the powers in the expression are too large")


def _check_node(n: Any) -> None:
    if not isinstance(n, dict) or not isinstance(n.get("k"), str) or n["k"] not in _SHAPE:
        raise BadAst("a node has no known kind")
    k = n["k"]
    if n.keys() - {"id"} != _SHAPE[k] | {"k"} or not isinstance(n.get("id", ""), str) or len(n.get("id", "")) > 100:
        raise BadAst(f"a {k} node has the wrong fields")
    if k == "num":
        v = n["v"]
        if type(v) not in (int, float) or v != v or abs(v) > MAX_ABS or (v and abs(v) < MIN_ABS):
            raise BadAst("a number is not finite, too large or too small")
    elif k == "sym" and not is_name(n["name"]):
        raise BadAst("a symbol name is not allowed")
    elif k == "fn" and n["name"] not in FNS:
        raise BadAst("a function is not known")
    elif k in ("int", "deriv") and not is_variable(n["v"]):
        raise BadAst("a variable name is not allowed")
    elif k in ("add", "mul") and not (isinstance(n["args"], list) and 1 <= len(n["args"]) <= MAX_ARGS):
        raise BadAst(f"a {k} node needs 1 to {MAX_ARGS} arguments")


def _small(f: Fraction) -> Fraction:
    if max(f.numerator.bit_length(), f.denominator.bit_length()) > MAX_BITS:
        raise BadAst("a number in the expression is too large")
    return f


def _const(n: dict[str, Any], seen: dict[int, Fraction | None]) -> Fraction | None:
    """The exact value of a constant subtree, when it has one."""
    if n["k"] == "num":
        return to_fraction(n["v"])
    if n["k"] in ("sym", "fn", "int", "deriv", "eq"):
        return None
    vals = [seen[id(c)] for c in children(n)]
    if n["k"] == "pow":
        base, exp = vals
        if exp is not None:
            if abs(exp) > MAX_EXPONENT or exp.denominator > MAX_EXPONENT:
                raise BadAst("an exponent is too large")
            if base is not None and exp.denominator == 1 and not (base == 0 and exp < 0):
                bits = max(base.numerator.bit_length(), base.denominator.bit_length())
                if bits * abs(exp) > MAX_BITS:
                    raise BadAst("a number in the expression is too large")
                return _small(base ** int(exp))
        return None
    if any(v is None for v in vals):
        return None
    if n["k"] == "neg":
        return -vals[0]
    if n["k"] == "div":
        return None if vals[1] == 0 else _small(vals[0] / vals[1])
    out = Fraction(0 if n["k"] == "add" else 1)
    for v in vals:
        out = _small(out + v if n["k"] == "add" else out * v)
    return out


def _degree(n: dict[str, Any], seen: dict[int, float], const: dict[int, Fraction | None]) -> float:
    """An upper bound on how large powers get when brackets are multiplied out."""
    ds = [seen[id(c)] for c in children(n)]
    match n["k"]:
        case "num": return 0
        case "sym": return 1
        case "pow":
            e = const[id(n["exp"])]
            return ds[0] + ds[1] if e is None else max(1, ds[0]) * max(1, abs(float(e)))
        case "mul" | "div": return sum(ds)
        case _: return max(ds)


# --- dimensions ----------------------------------------------------------------------------------

def check_units(units: Any) -> dict[str, tuple[Fraction, Fraction, Fraction]]:
    if not isinstance(units, dict) or len(units) > 100:
        raise BadAst("units must be an object with at most 100 symbols")
    out = {}
    for name, d in units.items():
        if not is_name(name) or not isinstance(d, dict) or d.keys() != {"M", "L", "T"}:
            raise BadAst("each unit needs a symbol name and the exponents M, L and T")
        if any(type(x) not in (int, float) or x != x or abs(x) > 20 or (x and abs(x) < 1e-6) for x in d.values()):
            raise BadAst("a unit exponent is not a small number")
        out[name] = tuple(to_fraction(d[x]) for x in "MLT")
    return out
