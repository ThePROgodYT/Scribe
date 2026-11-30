"""Typed ops: shape, application, inverses, replay and undo. Port of the store in web/src/core/air/store.ts
and of replayOps/fates in web/src/core/exam/bundle.ts. State changes only through these."""
from __future__ import annotations

import copy
from collections.abc import Callable
from typing import Any

from .canonical import GENESIS, UNDEFINED, canonical
from .chain import seal
from .citations import KEYS, citation_fault, entry_at, is_int
from .errors import Refusal, forbidden, invalid
from .policy import ACTORS, KINDS, TRANSFORMS, validate_op

Node = dict[str, Any]
Op = dict[str, Any]

NO_VERDICT = {"status": "unchecked", "checks": []}
MAX_OPS_PER_CALL = 200
MAX_NODES = 5000
MAX_OPS = 20_000

_FIELDS = {"kind", "target", "node", "path", "attr", "after", "transform", "actor", "label"}
_PER_KIND = {  # (required, optional) beyond kind, target, transform, actor, label
    "insert": ({"node"}, set()),
    "delete": (set(), set()),
    "replace_subtree": ({"after"}, {"path"}),
    "set_attr": ({"attr"}, {"after"}),
    "move": ({"after"}, set()),
}
_REQUIRED_NODE = {"id", "type", "parent", "order", "spoken_names", "payload", "claims", "derived_from", "source",
                  "validation", "confidence", "version"}
# identity is fixed, and a verdict may only come from a checker, so no op may set these in any mode
NEVER_SETTABLE = ("id", "type", "version", "validation")


def _str(x: Any, limit: int = 200) -> bool:
    return isinstance(x, str) and 0 < len(x) <= limit


def _strs(x: Any, limit: int = 1000) -> bool:
    return isinstance(x, list) and len(x) <= limit and all(isinstance(s, str) and len(s) <= 500 for s in x)


def node_shape(n: Any) -> str | None:
    """Why this is not a node envelope, or None. Never quotes content."""
    if not isinstance(n, dict):
        return "node must be an object"
    if any(k not in KEYS for k in n):
        return "node has an unknown field"
    if not _REQUIRED_NODE <= n.keys():
        return "node is missing a required field"
    if not (_str(n["id"]) and _str(n["type"]) and _str(n["order"]) and (n["parent"] is None or _str(n["parent"]))):
        return "node id, type, parent or order is not a string"
    if not (_strs(n["spoken_names"]) and _strs(n["derived_from"]) and _strs(n["claims"])):
        return "spoken_names, derived_from and claims must be lists of strings"
    src = n["source"]
    if not isinstance(src, dict) or src.get("transform") not in TRANSFORMS or not isinstance(src.get("utterances"), list):
        return "source must have utterances and a transform"
    for r in src["utterances"]:
        if not isinstance(r, dict) or not is_int(r.get("id")) or not isinstance(r.get("span"), list) or len(r["span"]) != 2:
            return "each cited utterance needs an id and a span of two numbers"
    if not isinstance(n["validation"], dict) or not isinstance(n["confidence"], dict) or not is_int(n["version"]):
        return "validation, confidence or version is malformed"
    if "role" in n and not isinstance(n["role"], str):
        return "role must be a string"
    return None


def check_shape(specs: Any) -> list[Op]:
    if not isinstance(specs, list) or not 1 <= len(specs) <= MAX_OPS_PER_CALL:
        raise invalid(f"ops must be a list of 1 to {MAX_OPS_PER_CALL} ops")
    out = []
    for i, s in enumerate(specs):
        where = f"ops.{i}"
        if not isinstance(s, dict) or any(k not in _FIELDS for k in s):
            raise invalid(f"{where}: unknown field")
        if s.get("kind") not in KINDS or s.get("transform") not in TRANSFORMS or s.get("actor") not in ACTORS or not _str(s.get("target")):
            raise invalid(f"{where}: kind, target, transform or actor is missing or unknown")
        need, may = _PER_KIND[s["kind"]]
        given = set(s) - {"kind", "target", "transform", "actor", "label"}
        if not need <= given or not given <= need | may:
            raise invalid(f"{where}: {s['kind']} has the wrong fields")
        for k in ("label", "path", "attr"):
            if k in s and not _str(s[k], 500):
                raise invalid(f"{where}: {k} must be a non-empty string")
        s = copy.deepcopy(s)
        if s["kind"] == "insert":
            fault = node_shape(s["node"])
            if fault:
                raise invalid(f"{where}: {fault}")
            if s["node"]["id"] != s["target"]:
                raise invalid(f"{where}: insert target and node id differ")
            s["node"]["validation"] = copy.deepcopy(NO_VERDICT)  # verdicts come from checkers, never from the caller
        if s["kind"] == "set_attr" and (s["attr"] in NEVER_SETTABLE or s["attr"] not in KEYS):
            # exam mode refuses most attributes as ungrounded in validate_op; these are refused in every mode
            raise forbidden("This attribute cannot be set by an op.", reason="not_settable")
        if s["kind"] == "move" and not _str(s["after"]):
            raise invalid(f"{where}: move needs a string position")
        out.append(s)
    return out


def apply_raw(nodes: dict[str, Node], s: Op) -> Any:
    """Apply one op in place and return what was there before (UNDEFINED when nothing was)."""
    kind, target = s["kind"], s["target"]
    if kind == "insert":
        if target in nodes:
            raise invalid("an op inserts an object that already exists")
        nodes[target] = copy.deepcopy(s["node"])
        return UNDEFINED
    n = nodes.get(target)
    if n is None:
        raise invalid("an op changes an object that does not exist")
    if kind == "delete":
        del nodes[target]
        return n
    n = dict(n)
    if kind == "replace_subtree":
        before = n["payload"]
        n["payload"] = copy.deepcopy(s["after"])
        n["version"] += 1
    elif kind == "set_attr":
        before = n.get(s["attr"], UNDEFINED)
        if "after" in s:
            n[s["attr"]] = copy.deepcopy(s["after"])
        else:
            n.pop(s["attr"], None)
        n["version"] += 1
    else:
        before = n["order"]
        n["order"] = str(s["after"])
    nodes[target] = n
    return before


def _defined(d: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in d.items() if v is not UNDEFINED}


def inverse_of(s: Op, before: Any) -> Op:
    base = {"target": s["target"], "transform": s["transform"], "actor": s["actor"],
            "label": f"undo: {s.get('label', s['kind'])}"}
    match s["kind"]:
        case "insert":
            return {**base, "kind": "delete"}
        case "delete":
            return {**base, "kind": "insert", "node": before}
        case "replace_subtree":
            return _defined({**base, "kind": "replace_subtree", "after": before, "path": s.get("path", UNDEFINED)})
        case "set_attr":
            return _defined({**base, "kind": "set_attr", "attr": s["attr"], "after": before})
        case _:
            return {**base, "kind": "move", "after": before}


def apply_ops(nodes: dict[str, Node], specs: list[Op], *, group: int, seq: int, prev: str, ts: float) -> list[Op]:
    """Apply specs to `nodes` and return the sealed ops that record it."""
    out: list[Op] = []
    for s in specs:
        before = apply_raw(nodes, s)
        op = seal(copy.deepcopy(_defined({**s, "seq": seq + len(out) + 1, "group": group, "before": before,
                                          "inverse": inverse_of(s, before), "ts": ts, "prevHash": prev})))
        prev = op["hash"]
        out.append(op)
    return out


def replay(ops: list[Op]) -> dict[str, Node]:
    nodes: dict[str, Node] = {}
    for o in ops:
        apply_raw(nodes, o)
    return nodes


# --- undo ----------------------------------------------------------------------------------------

def _effect(s: Op) -> str:
    return canonical(_defined({k: s.get(k, UNDEFINED) for k in ("kind", "target", "path", "attr", "after", "node")}))


def _label(o: Op) -> str:
    return o.get("label", o["kind"])


def _walk(ops: list[Op]) -> tuple[list[dict[str, Any]], list[int]]:
    groups: dict[int, list[Op]] = {}
    for o in ops:
        groups.setdefault(o["group"], []).append(o)
    fate: dict[int, dict[str, Any]] = {}
    undo: list[int] = []
    redo: list[int] = []

    def matches(g: list[Op], want: list[Op], word: str, labels: list[str]) -> bool:
        return len(g) == len(want) and all(
            _effect(o) == _effect(w) and o.get("label") == f"{word} {lab}" for o, w, lab in zip(g, want, labels))

    def row(gid: int, status: str, by: int | None = None, of: int | None = None) -> None:
        fate[gid] = {"group": gid, "status": status, "undoneBy": by, "ofGroup": of}

    for gid, g in groups.items():
        back = groups[undo[-1]][::-1] if undo else None
        fwd = groups[redo[-1]] if redo else None
        if back is not None and matches(g, [o["inverse"] for o in back], "undo", [_label(o) for o in back]):
            u = undo.pop()
            redo.append(u)
            row(u, "undone", by=gid)
            row(gid, "is an undo", of=u)
        elif fwd is not None and matches(g, fwd, "redo", [_label(o) for o in fwd]):
            r = redo.pop()
            undo.append(r)
            row(r, "stands")
            row(gid, "is a redo", of=r)
        else:
            undo.append(gid)
            redo = []
            row(gid, "stands")
    return [fate[g] for g in groups], undo


def fates(ops: list[Op]) -> list[dict[str, Any]]:
    return _walk(ops)[0]


def stands_stack(ops: list[Op]) -> list[int]:
    """Groups that can still be undone, oldest first."""
    return _walk(ops)[1]


# --- the whole gate ------------------------------------------------------------------------------

def _check_result(nodes: dict[str, Node], specs: list[Op], mode: str, ledger: list[dict[str, Any]],
                  is_undo: Callable[[], bool]) -> None:
    if len(nodes) > MAX_NODES:
        raise Refusal("payload_too_large", "The document has too many objects.")
    for s in specs:
        n = nodes.get(s["target"])
        if n is None:
            continue
        fault = node_shape(n)
        if fault:
            raise invalid(f"the change would leave a malformed object: {fault}")
        if mode == "practice":
            continue
        if s["kind"] == "insert" and "original" in n and canonical(n["original"]) != canonical(s["node"]["payload"]) and not is_undo():
            # an exact undo of a deletion brings back an edited object, whose edits are already in the log
            raise Refusal("ungrounded", "Refused: an object declares an original that differs from its content (citation check).")
        fault = citation_fault(n, ledger)
        if fault:
            raise Refusal("ungrounded", f"Refused in {mode} mode: {fault} (citation check).")


def propose(log: list[Op], specs: list[Op], mode: str, ledger: list[dict[str, Any]], ts: float) -> list[Op]:
    """Validate and apply one group on top of `log`. Returns the new ops; nothing is stored here."""
    if len(log) + len(specs) > MAX_OPS:
        raise Refusal("payload_too_large", "The op log is full.")
    for s in specs:
        validate_op(s, mode, lambda seq: entry_at(ledger, seq) is not None)
    nodes = replay(log)
    new = apply_ops(nodes, specs, group=(log[-1]["group"] if log else 0) + 1, seq=len(log),
                    prev=log[-1]["hash"] if log else GENESIS, ts=ts)
    _check_result(nodes, specs, mode, ledger, lambda: fates(log + new)[-1]["status"] == "is an undo")
    return new


def propose_undo(log: list[Op], count: int, actors: tuple[str, ...], mode: str, ledger: list[dict[str, Any]],
                 ts: float) -> list[Op]:
    """Append the inverses of the last `count` standing groups (fewer when there are fewer)."""
    work = list(log)
    for _ in range(count):
        stack = stands_stack(work)
        if not stack:
            break
        group = [o for o in work if o["group"] == stack[-1]]
        if any(o["actor"] not in actors for o in group):
            raise forbidden("The last change was made by someone else.")
        specs = [{**o["inverse"], "label": f"undo {_label(o)}"} for o in reversed(group)]
        work += propose(work, specs, mode, ledger, ts)
    return work[len(log):]
