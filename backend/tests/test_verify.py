from __future__ import annotations

import os
import time

import pytest

from app.trust import mathast
from app.trust.errors import Refusal
from app.trust.mathast import BadAst, check_ast
from app.trust.verify import BUDGET_MS, Verifier, parse_request

from .test_parity import fixture

x = {"k": "sym", "name": "x"}
y = {"k": "sym", "name": "y"}
e = {"k": "sym", "name": "e"}
C = {"k": "sym", "name": "C"}


def num(v): return {"k": "num", "v": v}
def add(*a): return {"k": "add", "args": list(a)}
def mul(*a): return {"k": "mul", "args": list(a)}
def neg(a): return {"k": "neg", "arg": a}
def div(a, b): return {"k": "div", "num": a, "den": b}
def pow_(a, b): return {"k": "pow", "base": a, "exp": b}
def fn(n, a): return {"k": "fn", "name": n, "arg": a}
def integral(b, v="x"): return {"k": "int", "body": b, "v": v}
def deriv(b, v="x"): return {"k": "deriv", "body": b, "v": v}
def eq(a, b): return {"k": "eq", "lhs": a, "rhs": b}


ex = pow_(e, x)


@pytest.fixture(scope="module")
def verifier():
    v = Verifier()
    yield v
    v.close()


def equiv(verifier, a, b):
    return verifier.run(parse_request({"check": "equivalent", "a": a, "b": b}))


def der(verifier, result, integrand, variable="x"):
    return verifier.run(parse_request({"check": "derivative_equals_integrand", "result": result, "integrand": integrand, "variable": variable}))


# --- derivative equals integrand -------------------------------------------------------------------

def test_the_maths_demo_is_verified(verifier):
    r = der(verifier, add(mul(x, ex), neg(ex), C), mul(x, ex))
    assert (r["verdict"], r["method"]) == ("verified", "symbolic")
    assert any("real" in a for a in r["assumptions"])
    assert any("constant of integration" in a for a in r["assumptions"])


def test_the_error_variant_is_a_conflict(verifier):
    r = der(verifier, add(mul(x, ex), ex, C), mul(x, ex))
    assert r["verdict"] == "conflict"
    assert "x*exp(x)" in r["derivative"]


def test_intermediate_step_with_an_integral(verifier):
    assert der(verifier, add(mul(x, ex), neg(integral(ex))), mul(x, ex))["verdict"] == "verified"
    assert der(verifier, integral(mul(x, ex)), mul(x, ex))["verdict"] == "verified"
    assert der(verifier, integral(mul(x, ex)), ex)["verdict"] == "conflict"


@pytest.mark.parametrize("result,integrand,want", [
    (fn("ln", x), div(num(1), x), "verified"),
    (neg(fn("ln", fn("cos", x))), fn("tan", x), "verified"),
    (div(pow_(fn("sin", x), num(2)), num(2)), mul(fn("sin", x), fn("cos", x)), "verified"),
    (mul(num(0.1), x), num(0.1), "verified"),
    (mul(num(0.1), x), num(0.1000001), "conflict"),
    (mul(y, x), y, "verified"),
    (fn("log", x), div(num(1), mul(x, fn("ln", num(10)))), "verified"),
    (fn("sqrt", x), div(num(1), mul(num(2), fn("sqrt", x))), "verified"),
    (pow_(x, y), mul(y, pow_(x, add(y, num(-1)))), "verified"),
])
def test_derivatives(verifier, result, integrand, want):
    assert der(verifier, result, integrand)["verdict"] == want


# --- equivalence -----------------------------------------------------------------------------------

@pytest.mark.parametrize("a,b,want", [
    (pow_(add(x, num(1)), num(2)), add(pow_(x, num(2)), mul(num(2), x), num(1)), "verified"),
    (add(pow_(fn("sin", x), num(2)), pow_(fn("cos", x), num(2))), num(1), "verified"),
    (div(x, add(x, num(-1))), add(div(x, x), num(-1)), "conflict"),
    (fn("ln", pow_(x, num(2))), mul(num(2), fn("ln", x)), "consistent"),   # true for x > 0 only: never Verified
    (fn("sqrt", pow_(x, num(2))), x, "conflict"),                          # false for x < 0
    (add(num(0.1), num(0.2)), num(0.3), "verified"),                       # exact decimals
    (pow_(num(2), div(num(1), num(2))), num(1.4142135623730951), "conflict"),
    (mul(num(2), num(3)), num(6), "verified"),
    (num(2), num(3), "conflict"),
    (deriv(pow_(x, num(3))), mul(num(3), pow_(x, num(2))), "verified"),
    (integral(mul(num(2), x)), integral(add(x, x)), "verified"),
    (integral(mul(num(2), x)), pow_(x, num(2)), "unchecked"),              # a constant is missing: not shown
    (deriv(integral(mul(x, y), "y")), integral(y, "y"), "verified"),
])
def test_equivalence(verifier, a, b, want):
    assert equiv(verifier, a, b)["verdict"] == want


def test_numeric_agreement_is_never_verified(verifier):
    r = equiv(verifier, fn("ln", pow_(x, num(2))), mul(num(2), fn("ln", x)))
    assert (r["verdict"], r["method"]) == ("consistent", "numeric")


@pytest.mark.parametrize("a,b", [
    (div(num(1), num(0)), div(num(1), num(0))),
    (div(num(1), add(x, neg(x))), div(num(1), add(x, neg(x)))),
    (div(x, add(pow_(fn("sin", x), num(2)), pow_(fn("cos", x), num(2)), num(-1))), num(5)),
    (mul(num(0), div(num(1), num(0))), num(0)),
    (pow_(num(0), num(-1)), num(1)),
    (pow_(add(x, neg(x)), neg(y)), num(1)),
    (fn("ln", num(0)), num(1)),
    (fn("sqrt", num(-1)), fn("sqrt", num(-1))),
    (fn("ln", num(-2)), fn("ln", num(-2))),
])
def test_expressions_without_a_value_are_never_verified(verifier, a, b):
    r = equiv(verifier, a, b)
    assert r["verdict"] == "unchecked", r


@pytest.mark.parametrize("a,b,want", [
    (eq(x, num(2)), eq(add(x, num(-2)), num(0)), "verified"),
    (eq(mul(num(2), x), num(4)), eq(x, num(2)), "verified"),
    (eq(x, num(2)), eq(x, num(3)), "unchecked"),
    (eq(pow_(x, num(2)), x), eq(x, num(1)), "unchecked"),                  # loses the root 0
    (eq(x, x), eq(y, y), "verified"),
    (eq(x, x), eq(x, num(1)), "unchecked"),
    (eq(num(1), num(2)), eq(num(3), num(5)), "verified"),                  # both never true
])
def test_equations(verifier, a, b, want):
    assert equiv(verifier, a, b)["verdict"] == want


def test_symbols_are_only_symbols(verifier):
    """Names that mean something to SymPy or Python are just symbols here."""
    for name in ("I", "E", "S", "N", "Q", "oo", "zoo", "nan", "lambda", "exit", "Integral0"):
        s = {"k": "sym", "name": name}
        assert equiv(verifier, s, s)["verdict"] == "verified"
        assert equiv(verifier, mul(s, s), num(-1))["verdict"] == "conflict"


# --- dimensions ------------------------------------------------------------------------------------

M, L, T = {"M": 1, "L": 0, "T": 0}, {"M": 0, "L": 1, "T": 0}, {"M": 0, "L": 0, "T": 1}
UNITS = {"m": M, "x": L, "t": T, "a": {"M": 0, "L": 1, "T": -2}, "g": {"M": 0, "L": 1, "T": -2}, "F": {"M": 1, "L": 1, "T": -2},
         "theta": {"M": 0, "L": 0, "T": 0}, "mu": {"M": 0, "L": 0, "T": 0}}


def s(n): return {"k": "sym", "name": n}


@pytest.mark.parametrize("expr,want", [
    (eq(s("F"), mul(s("m"), s("a"))), "verified"),
    (eq(s("a"), mul(s("g"), add(fn("sin", s("theta")), neg(mul(s("mu"), fn("cos", s("theta"))))))), "verified"),
    (eq(s("F"), mul(s("m"), s("m"))), "conflict"),
    (add(s("x"), s("t")), "conflict"),
    (fn("sin", s("x")), "conflict"),
    (eq(s("F"), s("unknown")), "unchecked"),
    (eq(s("x"), mul(div(num(1), num(2)), s("a"), pow_(s("t"), num(2)))), "verified"),
    (eq(pow_(fn("sqrt", s("x")), num(2)), s("x")), "verified"),
    (eq(deriv(s("x"), "t"), mul(s("a"), s("t"))), "verified"),
    (eq(integral(s("a"), "t"), s("x")), "conflict"),
    (pow_(num(2), s("x")), "conflict"),
    (pow_(s("x"), s("mu")), "conflict"),
    (mul(s("x"), s("m")), "verified"),
])
def test_dimensions(verifier, expr, want):
    r = verifier.run(parse_request({"check": "dimensions", "expr": expr, "units": UNITS}))
    assert r["verdict"] == want, r


DIM_CASES = fixture("dimensions")


@pytest.mark.parametrize("case", DIM_CASES["cases"], ids=lambda c: c["name"])
def test_dimensions_agree_with_the_typescript(verifier, case):
    """Hand-written verdicts, asserted by web/src/core/air/parity.test.ts too. Mostly: zero fits any unit."""
    r = verifier.run(parse_request({"check": "dimensions", "expr": case["expr"], "units": DIM_CASES["units"]}))
    assert r["verdict"] == case["want"], r


@pytest.mark.parametrize("zero", [0, 0.0, -0.0])
def test_every_spelling_of_zero(verifier, zero):
    z = num(zero)
    for ast in (eq(s("t"), z), eq(s("t"), add(s("t"), z)), eq(s("t"), mul(z, s("m"))), eq(neg(z), s("t"))):
        assert verifier.run(parse_request({"check": "dimensions", "expr": ast, "units": UNITS}))["verdict"] == "verified"
    for ast in (div(s("t"), z), pow_(z, z)):
        assert verifier.run(parse_request({"check": "dimensions", "expr": ast, "units": UNITS}))["verdict"] == "unchecked"


# --- malicious input -------------------------------------------------------------------------------

def deep(n):
    t = x
    for _ in range(n):
        t = neg(t)
    return t


BAD = {
    "not a node": 5, "null": None, "list": [], "no kind": {}, "unknown kind": {"k": "lambda", "body": "x"},
    "kind is a list": {"k": ["num"]},
    "extra field": {"k": "num", "v": 1, "__class__": "x"}, "missing field": {"k": "div", "num": x},
    "string number": num("1"), "bool number": num(True), "nan": num(float("nan")), "inf": num(float("inf")),
    "huge": num(1e16), "tiny": num(1e-300), "big int": num(10 ** 400),
    "code as symbol": s("__import__('os').system('echo')"), "call": s("f(x)"), "dunder": s("__class__"), "space": s("x y"), "empty": s(""),
    "long": s("x" * 100), "newline": s("x\n"), "dotted": s("os.system"), "unknown fn": fn("exec", x), "fn object": fn({"a": 1}, x),
    "args not list": {"k": "add", "args": "xy"}, "no args": add(), "too many args": add(*[x] * 101),
    "deep": deep(60), "very deep": deep(5000), "too many nodes": add(*[mul(x, x, x, x) for _ in range(99)]),
    "eq inside": add(eq(x, x), x), "int var": integral(x, "e"), "int var code": integral(x, "x)"), "deriv var": deriv(x, 5),
    "big exponent": pow_(x, num(101)), "negative exponent": pow_(x, num(-1000)), "computed exponent": pow_(x, mul(num(50), num(50))),
    "power tower": pow_(num(9), pow_(num(9), num(9))), "nested powers": pow_(pow_(add(x, y), num(50)), num(50)),
    "product of powers": mul(*[pow_(add(x, y), num(100))] * 6), "constant tower": pow_(pow_(num(99999), num(90)), num(90)),
    "fraction exponent": pow_(x, div(num(1), num(1000))), "id not text": {"k": "num", "v": 1, "id": {"a": 1}},
}


@pytest.mark.parametrize("name", BAD)
def test_malicious_asts_are_refused_before_any_computation(name):
    t0 = time.perf_counter()
    for body in ({"check": "equivalent", "a": BAD[name], "b": x},
                 {"check": "equivalent", "a": x, "b": BAD[name]},
                 {"check": "derivative_equals_integrand", "result": BAD[name], "integrand": x, "variable": "x"},
                 {"check": "dimensions", "expr": BAD[name], "units": {}}):
        with pytest.raises(Refusal) as err:
            parse_request(body)
        assert err.value.code == "validation_error"
        assert "import" not in err.value.detail
    assert time.perf_counter() - t0 < 1


@pytest.mark.parametrize("body", [
    None, [], {}, {"check": "eval"}, {"check": ["equivalent"]}, {"check": "equivalent", "a": x}, {"check": "equivalent", "a": x, "b": x, "budget": 99},
    {"check": "equivalent", "a": eq(x, x), "b": x}, {"check": "derivative_equals_integrand", "result": x, "integrand": x, "variable": "e"},
    {"check": "derivative_equals_integrand", "result": eq(x, x), "integrand": x, "variable": "x"},
    {"check": "dimensions", "expr": x, "units": []}, {"check": "dimensions", "expr": x, "units": {"x": {"M": 1}}},
    {"check": "dimensions", "expr": x, "units": {"x": {"M": 1e9, "L": 0, "T": 0}}}, {"check": "dimensions", "expr": x, "units": {"a b": M}},
    {"check": "dimensions", "expr": x, "units": {"x": {"M": True, "L": 0, "T": 0}}},
])
def test_bad_requests(body):
    with pytest.raises(Refusal) as err:
        parse_request(body)
    assert err.value.code == "validation_error"


def test_shared_subtrees_do_not_blow_up():
    t = x
    for _ in range(30):
        t = add(t, t)  # 2^30 nodes as a tree
    with pytest.raises(BadAst):
        check_ast(t, allow_eq=False)


def test_no_string_is_ever_parsed_as_an_expression():
    """The guarantee is in the code: no parser is reachable from the worker."""
    from pathlib import Path
    root = Path(mathast.__file__).parent
    for f in ("verify_worker.py", "verify.py", "mathast.py"):
        text = (root / f).read_text(encoding="utf-8")
        code = "\n".join(line for line in text.splitlines() if "(no sympify" not in line and "parse_expr, no eval" not in line)
        for word in ("sympify(", "parse_expr", "eval(", "exec(", "sp.S(", "lambdify", "pickle", "nsimplify"):
            assert word not in code.replace("evalf(", ""), (f, word)


# --- time -------------------------------------------------------------------------------------------

def alive(pid: int) -> bool:
    if os.name != "nt":
        try:
            os.kill(pid, 0)
            return True
        except ProcessLookupError:
            return False
    import ctypes
    k = ctypes.WinDLL("kernel32")
    k.OpenProcess.restype = ctypes.c_void_p
    h = k.OpenProcess(0x100000, False, pid)  # SYNCHRONIZE
    if not h:
        return False
    running = k.WaitForSingleObject(ctypes.c_void_p(h), 0) == 258
    k.CloseHandle(ctypes.c_void_p(h))
    return running


SLOW = [pow_(add(*[s(c) for c in "abcdfg"]), num(40)), pow_(add(*[s(c) for c in "abcdfh"]), num(40))]


def test_a_slow_check_is_killed_and_unchecked():
    v = Verifier(size=1)
    try:
        assert equiv(v, x, x)["verdict"] == "verified"
        pid = next(iter(v._live)).pid
        assert alive(pid)
        t0 = time.perf_counter()
        r = equiv(v, *SLOW)
        took = time.perf_counter() - t0
        assert r["verdict"] == "unchecked" and r["code"] == "checker_timeout"
        assert BUDGET_MS / 1000 - 0.1 <= took < BUDGET_MS / 1000 + 1.5
        deadline = time.perf_counter() + 5
        while alive(pid) and time.perf_counter() < deadline:
            time.sleep(0.05)
        assert not alive(pid)  # the interpreter itself, not only its launcher
        assert equiv(v, x, x)["verdict"] == "verified"  # a new worker takes over
    finally:
        v.close()


def test_the_budget_can_only_be_tightened():
    assert Verifier(budget_ms=60_000).budget_ms == 2000
    assert Verifier(budget_ms=0).budget_ms == 1


def test_a_dead_worker_is_unchecked_not_a_pass():
    v = Verifier(size=1)
    try:
        assert equiv(v, x, x)["verdict"] == "verified"
        w = next(iter(v._live))
        w.p.kill()
        w.p.wait()
        w.p.poll = lambda: None  # it dies after we looked
        r = equiv(v, x, x)
        assert r["verdict"] == "unchecked"
    finally:
        v.close()


def test_busy_when_every_worker_is_taken():
    import threading
    v = Verifier(size=1)
    try:
        equiv(v, x, x)
        slot = v._slots.get()
        t0 = time.perf_counter()
        with pytest.raises(Refusal) as err:
            equiv(v, x, x)
        assert err.value.code == "busy" and time.perf_counter() - t0 < 7
        v._slots.put(slot)
        out = []
        ts = [threading.Thread(target=lambda: out.append(equiv(v, x, x)["verdict"])) for _ in range(6)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        assert out == ["verified"] * 6
    finally:
        v.close()
