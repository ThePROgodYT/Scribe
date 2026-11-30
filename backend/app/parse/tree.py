"""From Claude's flat node list to the maths AST, or a refusal. Nothing here trusts the model.

Structured outputs cannot describe a recursive type, so the model sends a list of nodes with parent ids. The tree is
rebuilt here and then goes through the same check as every other tree a client may send (trust/mathast.py).
"""
from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ..trust.mathast import MAX_NODES, BadAst, check_ast

MAX_CANDIDATES = 3
MAX_OUTPUT_CHARS = 200_000

Kind = Literal["num", "sym", "add", "mul", "neg", "div", "pow", "fn", "int", "deriv", "eq"]
Slot = Literal["root", "arg", "args", "num", "den", "base", "exp", "body", "lhs", "rhs"]

# the children each kind must have, each exactly once ("args": two or more, in order)
_SLOTS: dict[str, tuple[str, ...]] = {
    "num": (), "sym": (), "add": ("args",), "mul": ("args",), "neg": ("arg",), "div": ("num", "den"), "pow": ("base", "exp"),
    "fn": ("arg",), "int": ("body",), "deriv": ("body",), "eq": ("lhs", "rhs"),
}
# the field that `value` becomes
_VALUE = {"num": "v", "sym": "name", "fn": "name", "int": "v", "deriv": "v"}
_NUMBER = re.compile(r"-?(?:0|[1-9][0-9]{0,15})(?:\.[0-9]{1,15})?")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class FlatNode(_Strict):
    id: str = Field(min_length=1, max_length=40)
    parent: str = Field(max_length=40)  # "" for the root
    slot: Slot
    order: int = Field(ge=0, lt=MAX_NODES)
    kind: Kind
    value: str = Field(max_length=40)  # "" for kinds that have none


class FlatCandidate(_Strict):
    nodes: list[FlatNode] = Field(min_length=1, max_length=MAX_NODES)


class BadCandidate(ValueError):
    """`reason` is one of a fixed list of words. It never quotes the content."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _object(props: dict[str, Any]) -> dict[str, Any]:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def _list(items: dict[str, Any]) -> dict[str, Any]:
    return {"type": "array", "items": items}


# Structured outputs take no lengths, ranges or recursion, so everything else is checked below.
_NODE = _object({
    "id": {"type": "string"}, "parent": {"type": "string"}, "slot": {"type": "string", "enum": list(get_args(Slot))},
    "order": {"type": "integer"}, "kind": {"type": "string", "enum": list(get_args(Kind))}, "value": {"type": "string"},
})
OUTPUT_SCHEMA = _object({"candidates": _list(_object({"nodes": _list(_NODE)}))})


def _leaf(n: FlatNode) -> dict[str, Any]:
    out: dict[str, Any] = {"k": n.kind}
    if n.kind not in _VALUE:
        if n.value:
            raise BadCandidate("value")
    elif n.kind == "num":
        if not _NUMBER.fullmatch(n.value):
            raise BadCandidate("number")
        v = float(n.value) if "." in n.value else int(n.value)
        out["v"] = int(v) if v == int(v) else v
    else:
        out[_VALUE[n.kind]] = n.value
    return out


def rebuild(raw: Any) -> dict[str, Any]:
    """One candidate as a checked AST, or BadCandidate."""
    try:
        nodes = FlatCandidate.model_validate(raw).nodes
    except ValidationError:
        raise BadCandidate("shape") from None
    by_id = {n.id: n for n in nodes}
    if len(by_id) != len(nodes):
        raise BadCandidate("duplicate_id")
    roots = [n for n in nodes if n.parent == ""]
    if len(roots) != 1:
        raise BadCandidate("root")
    root = roots[0]
    if root.order != 0 or any((n.slot == "root") != (n is root) for n in nodes):
        raise BadCandidate("slot")
    kids: dict[str, list[FlatNode]] = {n.id: [] for n in nodes}
    for n in nodes:
        if n is not root:
            if n.parent not in by_id:
                raise BadCandidate("orphan")
            kids[n.parent].append(n)
    # every node has one parent, so a node the root does not reach is on a cycle, or hangs from one
    order: list[str] = []
    stack = [root.id]
    while stack:
        i = stack.pop()
        order.append(i)
        stack += [c.id for c in kids[i]]
    if len(order) != len(nodes):
        raise BadCandidate("cycle")
    built: dict[str, dict[str, Any]] = {}
    for i in reversed(order):  # children first
        n, mine = by_id[i], kids[i]
        out = _leaf(n)
        need = _SLOTS[n.kind]
        if need == ("args",):
            mine = sorted(mine, key=lambda c: c.order)
            if len(mine) < 2 or any(c.slot != "args" or c.order != at for at, c in enumerate(mine)):
                raise BadCandidate("arity")
            out["args"] = [built[c.id] for c in mine]
        else:
            if Counter(c.slot for c in mine) != Counter(need) or any(c.order != 0 for c in mine):
                raise BadCandidate("arity")
            out |= {c.slot: built[c.id] for c in mine}
        built[i] = out
    try:
        check_ast(built[root.id], allow_eq=True)
    except BadAst:
        raise BadCandidate("not_allowed") from None
    return built[root.id]


def read_candidates(text: str) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """(valid trees, how many were dropped and why) from the model's JSON. ValueError when it is not that JSON at all."""
    if len(text) > MAX_OUTPUT_CHARS:
        raise ValueError("too long")
    try:
        x = json.loads(text)
    except RecursionError:
        raise ValueError("nested too deeply") from None
    if not isinstance(x, dict) or x.keys() != {"candidates"} or not isinstance(x["candidates"], list):
        raise ValueError("not a candidate list")
    good: list[dict[str, Any]] = []
    dropped: Counter[str] = Counter()
    for i, raw in enumerate(x["candidates"]):
        if i >= MAX_CANDIDATES:
            dropped["too_many"] += 1
            continue
        try:
            ast = rebuild(raw)
        except BadCandidate as e:
            dropped[e.reason] += 1
            continue
        if ast in good:
            dropped["duplicate"] += 1
        else:
            good.append(ast)
    return good, dict(dropped)
