"""Child process: runs one SymPy check at a time, over stdin/stdout, one JSON object per line.

The parent has already checked the AST (mathast.py) and kills this process when a check exceeds its budget.
SymPy objects are built node by node from typed data. Nothing is ever parsed from a string (no sympify, no
parse_expr, no eval), and no float ever enters: every number is an exact rational.
"""
from __future__ import annotations

import json
import os
import random
import sys
import threading
import time
from fractions import Fraction

MEMORY_LIMIT = 768 * 1024 * 1024


def limit_memory() -> None:
    """Best effort: a check that eats memory dies here instead of taking the machine with it."""
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class Basic(ctypes.Structure):
                _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                            ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                            ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                            ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]

            class Extended(ctypes.Structure):
                _fields_ = [("Basic", Basic), ("IoInfo", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                            ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                            ("PeakJobMemoryUsed", ctypes.c_size_t)]

            k = ctypes.WinDLL("kernel32", use_last_error=True)
            k.CreateJobObjectW.restype = wintypes.HANDLE
            k.GetCurrentProcess.restype = wintypes.HANDLE
            k.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
            k.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
            job = k.CreateJobObjectW(None, None)
            info = Extended()
            info.Basic.LimitFlags = 0x100  # JOB_OBJECT_LIMIT_PROCESS_MEMORY
            info.ProcessMemoryLimit = MEMORY_LIMIT
            if job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):
                k.AssignProcessToJobObject(job, k.GetCurrentProcess())
        else:
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT * 2, MEMORY_LIMIT * 2))
    except Exception:  # noqa: BLE001
        pass


import sympy as sp  # noqa: E402
from sympy.core.function import AppliedUndef  # noqa: E402

POINTS = 12
MIN_POINTS = 5
TOLERANCE = sp.Rational(1, 10 ** 20)  # both sides are exact, so 30 digits leave room

REAL = "Every symbol is a real number (e and pi are the constants). Equality is claimed only where both sides are defined, so a common factor may have been cancelled."
DECIMALS = "Decimals are read exactly as written (0.1 is one tenth)."
SAME_INT = "The same indefinite integral written twice means the same antiderivative."


class Undefined(Exception):
    pass


class Math:
    def __init__(self) -> None:
        self.ints: list[tuple[sp.Expr, sp.Symbol, sp.Expr]] = []  # (body, variable, stand-in)

    @staticmethod
    def sym(name: str) -> sp.Expr:
        return {"e": sp.E, "pi": sp.pi}.get(name) or sp.Symbol(name, real=True)

    def build(self, n: dict) -> sp.Expr:
        out = self._build(n)
        if out.has(sp.zoo, sp.oo, -sp.oo, sp.nan):
            raise Undefined("a division by zero, or another expression with no value")
        if out.has(sp.I):
            raise Undefined("an expression that is not a real number")
        return out

    def _build(self, n: dict) -> sp.Expr:
        k = n["k"]
        if k == "num":
            f = Fraction(repr(n["v"]))
            return sp.Rational(f.numerator, f.denominator)
        if k == "sym":
            return self.sym(n["name"])
        if k == "add":
            return sp.Add(*[self.build(a) for a in n["args"]])
        if k == "mul":
            return sp.Mul(*[self.build(a) for a in n["args"]])
        if k == "neg":
            return -self.build(n["arg"])
        if k == "div":
            num, den = self.build(n["num"]), self.build(n["den"])
            if exact_zero(den):
                raise Undefined("a division by zero")
            return num / den
        if k == "pow":
            base, exp = self.build(n["base"]), self.build(n["exp"])
            if exp.could_extract_minus_sign() and exact_zero(base):
                raise Undefined("a division by zero")
            return sp.Pow(base, exp)
        if k == "fn":
            a = self.build(n["arg"])
            if n["name"] in ("ln", "log") and exact_zero(a):
                raise Undefined("the logarithm of zero")
            return {"sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "ln": sp.log, "log": lambda x: sp.log(x) / sp.log(10),
                    "sqrt": sp.sqrt}[n["name"]](a)
        if k == "int":
            return self.integral(self.build(n["body"]), sp.Symbol(n["v"], real=True))
        if k == "deriv":
            return self.diff(self.build(n["body"]), sp.Symbol(n["v"], real=True))
        raise Undefined("an equation inside an expression")

    def integral(self, body: sp.Expr, v: sp.Symbol) -> sp.Expr:
        """Indefinite integrals stay opaque: evaluating one would drop the constant of integration."""
        for b, w, f in self.ints:
            if w == v and exact_zero(b - body):
                return f
        args = sorted(body.free_symbols | {v}, key=lambda s: s.name)
        f = sp.Function(f"Integral{len(self.ints)}", real=True)(*args)
        self.ints.append((body, v, f))
        return f

    def diff(self, expr: sp.Expr, v: sp.Symbol) -> sp.Expr:
        d = sp.diff(expr, v)
        for der in d.atoms(sp.Derivative):
            known = next(((b, w) for b, w, f in self.ints if f == der.expr), None)
            if known is None:
                raise Undefined("a derivative that cannot be taken")
            body, w = known
            d = d.xreplace({der: body if w == v else self.integral(self.diff(body, v), w)})
        return d


def exact_zero(e: sp.Expr) -> bool:
    """True only when exact rewriting reaches 0. False means 'not shown', never 'not zero'."""
    if e == 0:
        return True
    if not e.free_symbols and e.is_Rational:
        return False
    for step in (sp.expand, lambda x: sp.expand(sp.fraction(sp.together(x))[0]), lambda x: sp.expand(sp.powsimp(x)),
                 sp.trigsimp, sp.simplify):
        e = step(e)
        if e == 0:
            return True
    return False


def probe(a: sp.Expr, b: sp.Expr) -> tuple[bool | None, str]:
    """Compare at fixed random points, with 30 digits. None: too few points where both have a real value."""
    syms = sorted(a.free_symbols | b.free_symbols, key=lambda s: s.name)
    rnd = random.Random(7)
    valid = 0
    for i in range(POINTS * 3):
        if valid >= POINTS:
            break
        env = {s: sp.Rational(rnd.randint(300, 2500), 1000) * (-1 if i % 3 == 2 and rnd.random() < 0.7 else 1) for s in syms}
        x, y = (sp.N(z.subs(env), 30) for z in (a, b))
        if not (x.is_Float or x.is_Integer or x.is_Rational) or not (y.is_Float or y.is_Integer or y.is_Rational):
            continue
        valid += 1
        if abs(x - y) > TOLERANCE * max(1, abs(x), abs(y)):
            return False, ", ".join(f"{s.name} = {sp.N(env[s], 4)}" for s in syms[:4])
        if not syms:
            break
    return (True if valid >= MIN_POINTS or (valid and not syms) else None), ""


def out(verdict: str, method: str, detail: str, assumptions: list[str], **extra) -> dict:
    return {"verdict": verdict, "method": method, "detail": detail, "assumptions": assumptions, **extra}


def compare(m: Math, a: sp.Expr, b: sp.Expr, yes: str, no: str, assume: list[str], **extra) -> dict:
    if m.ints:
        assume = [*assume, SAME_INT]
    if exact_zero(a - b):
        return out("verified", "symbolic", yes, assume, **extra)
    if (a - b).atoms(AppliedUndef):
        return out("unchecked", "none", "It could not be shown exactly, and an indefinite integral cannot be tested with numbers.", assume, **extra)
    agree, where = probe(a, b)
    if agree is None:
        return out("unchecked", "none", "It could not be shown exactly, and there were too few points to test.", assume, **extra)
    if agree:
        return out("consistent", "numeric", "It agrees at every point tested, but it was not shown exactly.", assume, **extra)
    return out("conflict", "numeric", f"{no} They differ{f' at {where}' if where else ''}.", assume, **extra)


def derivative(req: dict) -> dict:
    m = Math()
    v = sp.Symbol(req["variable"], real=True)
    assume = [REAL, DECIMALS, f"Symbols other than {req['variable']} do not depend on it.", "The constant of integration is not checked."]
    d = m.diff(m.build(req["result"]), v)
    r = compare(m, d, m.build(req["integrand"]), "The derivative of the result equals the integrand.",
                "The derivative of the result is not the integrand.", assume)
    return {**r, "derivative": sp.sstr(d)[:500]}


def equivalent(req: dict) -> dict:
    m = Math()
    a, b = req["a"], req["b"]
    assume = [REAL, DECIMALS]
    if a["k"] != "eq" and b["k"] != "eq":
        return compare(m, m.build(a), m.build(b), "The two expressions are equal.", "The two expressions are not equal.", assume)
    d1 = m.build(a["lhs"]) - m.build(a["rhs"])
    d2 = m.build(b["lhs"]) - m.build(b["rhs"])
    if m.ints:
        assume.append(SAME_INT)
    z1, z2 = exact_zero(d1), exact_zero(d2)
    if z1 and z2:
        return out("verified", "symbolic", "Both equations are identities.", assume)
    if not z1 and not z2:
        ratio = sp.simplify(d1 / d2)
        if ratio.is_Rational and ratio != 0 and exact_zero(d1 - ratio * d2):
            return out("verified", "symbolic", "The two equations differ only by a constant factor and by moving terms across.", assume)
    return out("unchecked", "none", "The equations were not shown to be equivalent. Solving them is not attempted.", assume)


# --- dimensions -------------------------------------------------------------------------------------

class DimError(Exception):
    """`unchecked`: no verdict (a unit is not known, or the expression has no value); otherwise a conflict."""

    def __init__(self, msg: str, unchecked: bool = False):
        super().__init__(msg)
        self.unchecked = unchecked


ZERO = (Fraction(0),) * 3
# A zero written as such fits any unit: v = 0 is fine whatever v is. ANY is never the result of cancelling
# (x - x, 1 - 1) or of a symbol, and every other part of the expression is still checked.
ANY = None


def unit_text(d: tuple | None) -> str:
    if d is ANY:
        return "any units (it is zero)"
    return " ".join(f"{u}^{p}" if p != 1 else u for u, p in zip(("kg", "m", "s"), d) if p) or "no units"


def no_value(what: str) -> DimError:
    return DimError(f"There is {what}, so there is nothing to check.", unchecked=True)


def dim(n: dict, env: dict) -> tuple | None:
    def plus(a, b, k=1):
        return ANY if a is ANY or b is ANY else tuple(x + k * y for x, y in zip(a, b))

    k = n["k"]
    if k == "num":
        return ANY if n["v"] == 0 else ZERO
    if k == "sym":
        if n["name"] not in env:
            raise DimError(f"No unit is known for {n['name']}.", unchecked=True)
        return env[n["name"]]
    if k == "neg":
        return dim(n["arg"], env)
    if k == "add":
        ds = [(i, d) for i, d in enumerate([dim(a, env) for a in n["args"]], 1) if d is not ANY]
        if not ds:
            return ANY
        (i0, d0), *rest = ds
        for i, d in rest:
            if d != d0:
                raise DimError(f"Term {i0} has {unit_text(d0)} but term {i} has {unit_text(d)}, so they cannot be added.")
        return d0
    if k == "mul":
        ds = [dim(a, env) for a in n["args"]]
        acc = ZERO
        for d in ds:
            acc = plus(acc, d)
        return acc
    if k == "div":
        top, bottom = dim(n["num"], env), dim(n["den"], env)
        if bottom is ANY:
            raise no_value("a division by zero")
        return plus(top, bottom, -1)
    if k == "pow":
        b, e = dim(n["base"], env), literal(n["exp"])
        if e is not None:
            if b is ANY and e <= 0:
                raise no_value("zero to a power that is not positive")
            return ANY if b is ANY else tuple(x * e for x in b)
        if dim(n["exp"], env) not in (ZERO, ANY):
            raise DimError("An exponent must have no units.")
        if b is ANY:
            raise no_value("zero to a power that may not be positive")
        if b != ZERO:
            raise DimError("A quantity with units cannot be raised to a symbolic power.")
        return ZERO
    if k == "fn":
        a = dim(n["arg"], env)
        if a is ANY and n["name"] in ("ln", "log"):
            raise no_value("the logarithm of zero")
        if n["name"] == "sqrt":
            return ANY if a is ANY else tuple(x / 2 for x in a)
        if a not in (ZERO, ANY):
            raise DimError(f"{n['name']} needs an argument with no units, but it has {unit_text(a)}.")
        return ZERO
    if n["v"] not in env:
        raise DimError(f"No unit is known for {n['v']}.", unchecked=True)
    return plus(dim(n["body"], env), env[n["v"]], 1 if k == "int" else -1)


def literal(n: dict) -> Fraction | None:
    if n["k"] == "num":
        return Fraction(repr(n["v"]))
    if n["k"] == "neg":
        v = literal(n["arg"])
        return None if v is None else -v
    if n["k"] == "div":
        a, b = literal(n["num"]), literal(n["den"])
        return None if a is None or not b else a / b
    return None


def dimensions(req: dict) -> dict:
    env = {k: tuple(Fraction(x) for x in v) for k, v in req["units"].items()}
    assume = ["Units are the M, L, T exponents given in the request; nothing is inferred.",
              "Agreement of units does not show that the formula is right."]
    e = req["expr"]
    try:
        if e["k"] != "eq":
            return out("verified", "symbolic", f"The expression is dimensionally consistent: {unit_text(dim(e, env))}.", assume)
        left, right = dim(e["lhs"], env), dim(e["rhs"], env)
    except DimError as err:
        return out("unchecked" if err.unchecked else "conflict", "none" if err.unchecked else "symbolic", str(err), assume)
    if left is ANY or right is ANY:
        other = right if left is ANY else left
        return out("verified", "symbolic", f"Zero fits any unit; the other side has {unit_text(other)}.", assume)
    if left == right:
        return out("verified", "symbolic", f"Both sides have {unit_text(left)}.", assume)
    return out("conflict", "symbolic", f"The left side has {unit_text(left)} but the right side has {unit_text(right)}.", assume)


CHECKS = {"derivative_equals_integrand": derivative, "equivalent": equivalent, "dimensions": dimensions}


def handle(req: dict) -> dict:
    try:
        return CHECKS[req["check"]](req)
    except Undefined as e:
        return out("unchecked", "none", f"There is {e}, so nothing was compared.", [REAL])
    except (MemoryError, RecursionError):
        return out("unchecked", "none", "The check needed too much memory.", [])
    except Exception:  # noqa: BLE001  SymPy failed: no verdict, and no message that could quote content
        return out("unchecked", "none", "The check could not be completed.", [])


deadline: list[float] = [float("inf")]


def watchdog() -> None:
    """If the parent is gone and cannot kill us, stop anyway."""
    while True:
        time.sleep(0.5)
        if time.monotonic() > deadline[0]:
            os._exit(3)


def main() -> None:
    limit_memory()
    threading.Thread(target=watchdog, daemon=True).start()
    exact_zero(sp.sin(sp.Symbol("x")) ** 2 + sp.cos(sp.Symbol("x")) ** 2 - 1)  # warm the caches
    reply, sys.stdout = sys.stdout, sys.stderr
    print(json.dumps({"pid": os.getpid()}), file=reply, flush=True)
    for line in sys.stdin:
        deadline[0] = time.monotonic() + 10
        result = handle(json.loads(line))
        deadline[0] = float("inf")
        print(json.dumps(result), file=reply, flush=True)


if __name__ == "__main__":
    main()
