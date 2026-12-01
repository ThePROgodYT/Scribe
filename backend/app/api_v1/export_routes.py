"""A stored document as a file: its objects in order, each with the word of its verdict, what was and was not checked, and on request the
original words and the list of transformations.

Made while the request waits, and kept nowhere: the tools work in a temporary directory that is deleted before the answer is sent. There is
no link, so nothing to keep private and nothing to expire. DOCX and PDF are made by app/export.py (the service of /v1/exports), LaTeX, HTML
and Markdown by the renderers of web/src/core/doc, in a Node process that can reach nothing.
"""
from __future__ import annotations

import importlib.util
import logging
import re
import subprocess
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Response
from pydantic import ValidationError

from .. import export, tools
from ..errors import ProblemError
from ..models import _BAD_CHARS, _CODE_LANG, ExportDoc
from . import compiled
from .document_routes import Based, mine
from .documents import path_id
from .errors import ApiError
from .routes import Body, The, Who, no_exam_credentials, rate, read

log = logging.getLogger("scribe.api_v1")
router = APIRouter(prefix="/api/v1", dependencies=[Depends(no_exam_credentials), Depends(rate)])

MAX_FILE = 20 * 1024 * 1024
MAX_BLOCKS, MAX_LINES, TABLE_ROWS, MAX_POINTS = 1900, 60, 200, 1000
TEXT_TYPES = {"latex": ("application/x-tex", "tex"), "html": ("text/html; charset=utf-8", "html"), "markdown": ("text/markdown; charset=utf-8", "md")}
WORD = {"verified": "Verified", "consistent": "Consistent", "unchecked": "Unchecked", "conflict": "Conflict", "invalid": "Invalid"}


class Export(Based):
    format: Literal["docx", "pdf", "latex", "html", "markdown"]
    appendix: bool = False


@router.post("/documents/{doc}/export")
def export_document(doc: str, api: The, who: Who, data: Body) -> Response:
    p, at = read(Export, data), path_id(doc)
    with mine(api, who) as d:
        it = compiled.current(compiled.look(d.s, who.user_id, at), p.base_version)
        title = d.summary(at)["title"]
    # no transaction is open from here on
    out, owners = to_doc(it, title, compiled.compilation(it, api.compiler.engine), p.appendix)
    res, typed = render(api, out, owners, p.format)
    headers = export.download_headers(title, res)
    if p.format == "html":
        headers["Content-Security-Policy"] = "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'"
    headers["X-Scribe-Typed-Equations"] = str(typed)
    return Response(res.data, media_type=res.content_type, headers=headers)


# --- what the file says -----------------------------------------------------------------------------------------------

Block = dict[str, Any]


def _t(s: str, mark: str = "text") -> dict[str, Any]:
    return {"t": mark, "s": s}


def _para(s: str, mark: str = "text") -> Block:
    return {"k": "para", "inlines": [_t(s, mark)]}


class Doc:
    def __init__(self) -> None:
        self.blocks: list[Block] = []
        self.owners: list[str | None] = []  # the object that a block shows
        self.object: str | None = None
        self.replaced = 0  # characters that a document file cannot hold

    def clean(self, s: str) -> str:
        out, n = _BAD_CHARS.subn("�", s)
        self.replaced += n
        return out

    def add(self, *blocks: Block) -> None:
        for b in blocks:
            self.blocks.append(b)
            self.owners.append(self.object)
            if len(self.blocks) > MAX_BLOCKS:
                raise ApiError("limit_reached", "This document is too long for one file.", limit="export_blocks", max=MAX_BLOCKS)

    def text(self, s: str) -> None:
        """Every line as its own paragraph; text of very many lines as one block, so that none is lost."""
        lines = [x for x in self.clean(s).split("\n") if x.strip()]
        if len(lines) > MAX_LINES:
            self.add({"k": "code", "text": self.clean(s)})
        else:
            self.add(*(_para(x) for x in lines))

    def table(self, header: list[str], rows: list[list[str]]) -> None:
        for i in range(0, len(rows), TABLE_ROWS):  # a row is never left out: a long table becomes several
            self.add({"k": "table", "header": [[_t(h)] for h in header], "rows": [[[_t(self.clean(c))] for c in r] for r in rows[i:i + TABLE_ROWS]]})


def _payload(d: Doc, o: dict[str, Any]) -> None:
    p = o["payload"]
    match o["kind"]:
        case "heading":
            d.add({"k": "heading", "level": p["level"], "inlines": [_t(d.clean(p["text"]))]})
        case "list":
            if p["items"]:
                d.add({"k": "list", "ordered": p["ordered"], "items": [[_t(d.clean(x))] for x in p["items"]]})
        case "equation":
            tex = d.clean(p["latex"])
            d.add({"k": "math", "tex": tex} if tex.strip() else {"k": "code", "text": tex})
            if p.get("variables"):
                d.table(["Symbol", "Meaning", "Unit"], [[v["symbol"], v["meaning"], v.get("unit", "")] for v in p["variables"]])
        case "diagram":
            d.add(_para("Diagram, as text (the drawing itself is not in this file):", "em"))
            if p["labels"]:
                d.add({"k": "list", "ordered": False, "items": [[_t(d.clean(x))] for x in p["labels"]]})
        case "graph":
            d.add(_para(f"Graph of {d.clean(p['y_label'])} against {d.clean(p['x_label'])}, as a table (the drawing itself is not in this file):", "em"))
            d.table([d.clean(p["x_label"]) or "x", d.clean(p["y_label"]) or "y"], [[f"{q['x']:.6g}", f"{q['y']:.6g}"] for q in p["points"][:MAX_POINTS]])
        case "code":
            d.add({"k": "code", "lang": p["language"] if _CODE_LANG.match(p["language"]) else None, "text": d.clean(p["code"])})
        case "music":
            if p["notation"]:
                d.add(_para(d.clean(p["notation"]), "em"))
            d.add({"k": "code", "text": d.clean(p["text"])})
        case _:  # paragraph, label
            d.text(p["text"])
    if o["description"] and o["kind"] in ("diagram", "graph", "music"):
        d.text(o["description"])


def _said_of(o: dict[str, Any]) -> str:
    """The word of the verdict, and who said it. Never more than that."""
    said = WORD[o["verdict"]] + "."
    if o["verdict"] in ("verified", "consistent"):
        by = sorted({str(c.get("checker", "")) for c in o["checks"] if c.get("verdict") == o["verdict"]})
        said += f" By the deterministic check {', '.join(by)}." if by else ""
    elif o["verdict"] in ("conflict", "invalid"):
        said += " " + next((str(c.get("detail", ""))[:600] for c in o["checks"] if c.get("verdict") == o["verdict"]), "")
    elif o["air"] is None:
        said += " Made or changed by hand, and not checked."
    if o["validation_state"] == "needs-review":
        said += " Needs review."
    if o["actor"] == "ai_proposal" and o["transform"] in ("T4", None):
        said += " An AI suggested this, and the student picked it. Nothing has checked it."
    elif o["transform"] in ("T2", "T3", "T4") or o["actor"] == "ai_proposal":
        said += f" Some of it is not the student's own wording ({o['transform'] or 'unclassified'})."
    return said


def to_doc(it: compiled.Seen, title: str, c: dict[str, Any], appendix: bool) -> tuple[ExportDoc, list[str | None]]:
    d, changes = Doc(), compiled.transformations(it)
    for o in it.objects:
        d.object = o["id"]
        if o["title"] and o["kind"] != "heading":
            d.add(_para(d.clean(o["title"]), "strong"))
        _payload(d, o)
        d.add(_para(d.clean(f"[{_said_of(o)}]"), "em"))
        for x in changes:  # what was changed in the wording, where it is: with whose rules, and what the student had said
            if x["object_id"] == o["id"] and x["what"] in ("wording", "cut") and x["status"] in ("applied", "accepted"):
                d.add(_para(d.clean(f"[{x['class']}, {x['status']}; by {x['by']}. The student's words were: “{(x['before'] or '')[:600]}”]"), "em"))
    d.object = None
    if not it.objects:
        d.add(_para("This document has no objects."))
    _statement(d, it, c, changes)
    if appendix:
        _appendix(d, it, changes)
    if d.replaced:
        d.add(_para(f"{d.replaced} character(s) that a file of this kind cannot hold are shown as �."))
    try:
        return ExportDoc.model_validate({"title": title, "lang": it.language, "blocks": d.blocks}), d.owners
    except ValidationError:
        log.warning("export: the document did not fit its own model")
        raise ApiError("export_failed", "The export failed. Nothing was stored.") from None


def _n(n: int, what: str, more: str | None = None) -> str:
    return f"{n} {what if n == 1 else more or what + 's'}"


def _statement(d: Doc, it: compiled.Seen, c: dict[str, Any], changes: list[dict[str, Any]]) -> None:
    d.add({"k": "heading", "level": 2, "inlines": [_t("What was checked, and what was not")]})
    count = {w: sum(o["verdict"] == w for o in it.objects) for w in WORD}
    held = sum(x["status"] == "held" for x in changes)
    unread = sum(w["state"] == "unread" for w in c["words"])
    new = sum(w["state"] == "not-compiled" for w in c["words"])
    hand = sum(o["air"] is None for o in it.objects)
    says = [f"{_n(len(it.objects), 'object')}: " + ", ".join(f"{n} {WORD[w]}" for w, n in count.items()) + ".",
            "Only deterministic checks say Verified or Consistent, about that object and nothing more. Unchecked means that nothing checked it. A verdict is not a mark.",
            "No fact was checked against any source, and no one has read this document for SCRIBE."]
    if not c["compiled"]:
        says.append("These objects were not compiled from words, so no check has run on them.")
    elif not c["current"]:
        says.append("The document was changed after it was last compiled or checked, so its questions and conflicts may not all be shown here.")
    for n, text in ((hand, "made or changed by hand, and unchecked"), (sum(o["validation_state"] == "needs-review" for o in it.objects), "to be reviewed"),
                    (sum(o["actor"] == "ai_proposal" for o in it.objects), "with wording that an AI, or rules that stand in for one, proposed")):
        if n:
            says.append(f"{_n(n, 'object')} {text}.")
    if c["questions"]:
        says.append(f"{_n(len(c['questions']), 'question')} of SCRIBE not answered.")
    if unread:
        says.append(f"{_n(unread, 'piece')} of the student's words could not be read, and " + ("is" if unread == 1 else "are") + " kept as given.")
    if new:
        says.append(f"{_n(new, 'piece')} of the student's words not compiled, so not among the objects.")
    if held:
        says.append(f"{_n(held, 'proposed change')} still held: not accepted by the student, and not part of this document.")
    says.append(f"Practice work, made by SCRIBE from version {it.version} of the document on {datetime.now(UTC):%Y-%m-%d %H:%M} UTC. It is not an answer script, and nothing was submitted.")
    d.add({"k": "list", "ordered": False, "items": [[_t(x)] for x in says]})


def _appendix(d: Doc, it: compiled.Seen, changes: list[dict[str, Any]]) -> None:
    d.add({"k": "heading", "level": 2, "inlines": [_t("The original words")]},
          _para("Exactly as they were given, in their order, with the kinds of line ends that this file has. Nothing in SCRIBE changes them."))
    for w in it.words:
        d.add(_para(f"{w['seq']}. {w['kind']}, {w['language']}, {'written by SCRIBE for a button' if w['given'] == 'button' else 'given in words'}:", "strong"),
              {"k": "code", "text": d.clean(w["text"])})
    if not it.words:
        d.add(_para("There are none."))
    d.add({"k": "heading", "level": 2, "inlines": [_t("The transformations")]},
          _para("T0 transcription, T1 notation, T2 wording, T3 content, T4 added by an AI. What was held, rejected or overtaken is not part of this document, and its text is not shown."))
    place = {o["id"]: str(n) for n, o in enumerate(it.objects, 1)}
    short = lambda s: (s or "")[:199] + ("…" if len(s or "") > 199 else "")  # noqa: E731
    rows = []
    for x in changes:
        mine = x["status"] in ("applied", "accepted")
        rows.append([place.get(x["object_id"] or "", "-"), x["what"], x["class"] or "not classified", x["status"], x["by"] or x["actor"],
                     short(x["before"]), short(x["after"]) if mine else "(not part of this document)"])
    if rows:
        d.table(["Object", "What", "Class", "Status", "By", "Before", "After"], rows)
    else:
        d.add(_para("There are none."))


# --- the tools ------------------------------------------------------------------------------------------------------------

def render(api: Any, doc: ExportDoc, owners: list[str | None], fmt: str) -> tuple[export.Result, int]:
    """The file, and how many equations are in it as they were typed (only the renderers of text do that)."""
    if not export.slots.acquire(blocking=False):
        raise ApiError("busy", "Too many exports at once; retry shortly.")
    try:
        if fmt in TEXT_TYPES:
            res, typed = _text(api, doc, fmt)
        else:
            res, typed = _file(doc, owners, fmt), 0
    finally:
        export.slots.release()
    if len(res.data) > MAX_FILE:
        raise ApiError("limit_reached", "The file would be too large.", limit="export_bytes", max=MAX_FILE)
    return res, typed


def _text(api: Any, doc: ExportDoc, fmt: str) -> tuple[export.Result, int]:
    try:
        got = api.renderer.run({"format": fmt, "doc": doc.model_dump(exclude_none=True)})
        text, typed = got["text"], got["typed"]
        if not isinstance(text, str) or not isinstance(typed, list):
            raise TypeError
    except (KeyError, TypeError):
        raise ApiError("export_failed", "The export failed. Nothing was stored.") from None
    except ApiError as e:
        if e.code != "compiler_unavailable":
            raise
        reason = e.extra.get("reason")
        if reason == "timeout":
            raise ApiError("export_timeout", "The export took too long and was stopped.") from None
        raise ApiError("export_unavailable", "This format cannot be made on this server just now. DOCX and PDF do not need what is missing.", reason=f"renderer_{reason}") from None
    kind, ext = TEXT_TYPES[fmt]
    return export.Result(text.encode("utf-8", "replace"), kind, ext), len(typed)


def _file(doc: ExportDoc, owners: list[str | None], fmt: str) -> export.Result:
    try:
        tools.pandoc_info()
    except (OSError, subprocess.SubprocessError, ValueError, KeyError):
        raise ApiError("export_unavailable", "Pandoc is not installed on this server, so DOCX and PDF cannot be made.", reason="no_pandoc") from None
    if fmt == "pdf" and importlib.util.find_spec("typst") is None:
        raise ApiError("export_unavailable", "The PDF engine is not installed on this server.", reason="no_typst")
    try:
        return export.export(doc, fmt)
    except ProblemError as e:
        raise _refusal(e, owners) from None
    except OSError:
        log.warning("export: %s", fmt)
        raise ApiError("export_failed", "The export failed. Nothing was stored.") from None


def _refusal(e: ProblemError, owners: list[str | None]) -> ApiError:
    """The same refusals as /v1/exports, without its words of the document, and with the object it is about."""
    match e.code:
        case "unparseable":
            at = {int(m[1]) - 1 for b in e.extra.get("blocks", [{"where": e.detail}]) if (m := re.match(r"Block (\d+)", str(b.get("where", ""))))}
            ids = sorted({owners[i] for i in at if i < len(owners) and owners[i]})  # type: ignore[type-var]
            return ApiError("unparseable", "An equation could not be made into a real one, so nothing was exported. Correct it, or choose LaTeX, HTML or Markdown, which show it as typed.",
                            object_ids=ids)
        case "unsupported_glyphs":
            return ApiError("unsupported_glyphs", e.detail, characters=e.extra.get("characters", []))
        case "unsafe_content":
            return ApiError("unsafe_content", e.detail)
        case "payload_too_large":
            return ApiError("limit_reached", "This document is too large for one file.", limit="export_size", max=MAX_FILE)
        case "export_timeout":
            return ApiError("export_timeout", "The export took too long and was stopped.")
        case "export_unavailable":
            return ApiError("export_unavailable", "The tool for this format could not be started.", reason="tool")
    log.warning("export: %s", e.code)
    return ApiError("export_failed", "The export failed. Nothing was stored.")
