"""Build the Pandoc JSON AST directly from validated blocks.

Student text only ever becomes the payload of Str / Code / Math nodes. It is never concatenated
into markup of any format, and no RawBlock / RawInline node is ever produced.
"""
from __future__ import annotations

import base64
import re
from dataclasses import dataclass, field
from typing import Any

from .config import LIMITS
from .errors import ProblemError
from .images import Png, decode_png
from .models import (CodeB, CodeI, EmI, ExportDoc, Heading, ImageB, ListB, MathB, MathI, Para,
                     StrongI, TableB, TextI)

Node = dict[str, Any]
NOATTR: list = ["", [], []]


@dataclass
class MathRef:
    where: str
    tex: str


@dataclass
class Built:
    ast: Node
    maths: list[MathRef] = field(default_factory=list)
    images: list[Png] = field(default_factory=list)
    alts: list[str] = field(default_factory=list)
    text: str = ""  # all student text, used for the glyph-coverage check


def _n(t: str, c: Any = None) -> Node:
    return {"t": t} if c is None else {"t": t, "c": c}


class Builder:
    def __init__(self, target: str, img_prefix: str = "img"):
        self.target = target  # "docx" | "pdf"
        self.img_prefix = img_prefix
        self.maths: list[MathRef] = []
        self.images: list[Png] = []
        self.alts: list[str] = []
        self.chars: list[str] = []
        self.total = 0

    # -- text ------------------------------------------------------------------------------
    def _count(self, s: str) -> None:
        self.total += len(s)
        if self.total > LIMITS.max_total_chars:
            raise ProblemError(413, "payload_too_large", "Document too large",
                               f"Document text exceeds {LIMITS.max_total_chars} characters.")
        self.chars.append(s)

    def text(self, s: str) -> list[Node]:
        self._count(s)
        s = s.replace("\r\n", "\n").replace("\r", "\n")
        out: list[Node] = []
        for i, line in enumerate(s.split("\n")):
            if i:
                out.append(_n("LineBreak"))
            if line:
                out.extend(self._str(line))
        return out

    def _str(self, line: str) -> list[Node]:
        if self.target != "pdf":
            return [_n("Str", line)]
        # Typst's markup lexer applies "smart" rewrites and line-start markers that pandoc's typst
        # writer does not escape: "..." becomes an ellipsis, "-?" a soft hyphen, and a leading "- ",
        # "+ ", "= ", "/ " or "1. " starts a list/heading/term. Break each such spot with a pandoc-native
        # styled span (a typst:text: attribute, not a raw node) so the characters come out unchanged.
        protect: set[int] = {m.start() + k for m in re.finditer(r"\.{3,}", line) for k in range(len(m.group()))}
        protect |= {m.start() for m in re.finditer(r"-(?=\?)", line)}
        if line[0] in "-+=/":
            protect.add(0)
        m = re.match(r"\d+(\.)(?:\s|$)", line)
        if m:
            protect.add(m.start(1))
        out: list[Node] = []
        buf: list[str] = []
        for i, ch in enumerate(line):
            if i in protect:
                if buf:
                    out.append(_n("Str", "".join(buf)))
                    buf = []
                out.append(_n("Span", [["", [], [["typst:text:fill", "black"]]], [_n("Str", ch)]]))
            else:
                buf.append(ch)
        if buf:
            out.append(_n("Str", "".join(buf)))
        return out

    def inlines(self, items: list, where: str) -> list[Node]:
        if len(items) > LIMITS.max_inlines:
            raise ProblemError(413, "payload_too_large", "Document too large",
                               f"{where}: more than {LIMITS.max_inlines} inline items.")
        out: list[Node] = []
        for j, it in enumerate(items):
            if isinstance(it, TextI):
                out.extend(self.text(it.s))
            elif isinstance(it, StrongI):
                out.append(_n("Strong", self.text(it.s)))
            elif isinstance(it, EmI):
                out.append(_n("Emph", self.text(it.s)))
            elif isinstance(it, CodeI):
                self._count(it.s)
                out.append(_n("Code", [NOATTR, it.s]))
            elif isinstance(it, MathI):
                self.maths.append(MathRef(f"{where}, inline {j + 1} (math)", it.tex))
                out.append(_n("Math", [_n("InlineMath"), it.tex]))
        return out

    # -- blocks ----------------------------------------------------------------------------
    def block(self, b: Any, i: int) -> list[Node]:
        where = f"Block {i + 1}"
        if isinstance(b, Heading):
            return [_n("Header", [b.level, NOATTR, self.inlines(b.inlines, where + " (heading)")])]
        if isinstance(b, Para):
            return [_n("Para", self.inlines(b.inlines, where + " (para)"))]
        if isinstance(b, ListB):
            if len(b.items) > LIMITS.max_list_items:
                raise ProblemError(413, "payload_too_large", "Document too large",
                                   f"{where}: more than {LIMITS.max_list_items} list items.")
            items = [[_n("Plain", self.inlines(it, f"{where} (list), item {n + 1}"))]
                     for n, it in enumerate(b.items)]
            if b.ordered:
                return [_n("OrderedList", [[1, _n("Decimal"), _n("Period")], items])]
            return [_n("BulletList", items)]
        if isinstance(b, MathB):
            self.maths.append(MathRef(f"{where} (math)", b.tex))
            return [_n("Para", [_n("Math", [_n("DisplayMath"), b.tex])])]
        if isinstance(b, CodeB):
            self._count(b.text)
            return [_n("CodeBlock", [["", [b.lang] if b.lang else [], []], b.text])]
        if isinstance(b, TableB):
            return [self.table(b, where)]
        if isinstance(b, ImageB):
            return [self.image(b, where)]
        raise AssertionError(type(b))  # pragma: no cover

    def table(self, b: TableB, where: str) -> Node:
        where += " (table)"
        ncols = len(b.header)
        if ncols == 0:
            raise ProblemError(422, "validation_error", "Invalid table", f"{where}: header is empty.")
        if ncols > LIMITS.max_table_cols or len(b.rows) > LIMITS.max_table_rows:
            raise ProblemError(413, "payload_too_large", "Document too large",
                               f"{where}: more than {LIMITS.max_table_cols} columns or "
                               f"{LIMITS.max_table_rows} rows.")
        for r, row in enumerate(b.rows):
            if len(row) != ncols:
                raise ProblemError(422, "validation_error", "Invalid table",
                                   f"{where}: row {r + 1} has {len(row)} cells but the header has {ncols}.")

        def cell(inl: list, w: str) -> list:
            return [NOATTR, _n("AlignDefault"), 1, 1, [_n("Plain", self.inlines(inl, w))]]

        head = [NOATTR, [[NOATTR, [cell(h, f"{where}, header {n + 1}") for n, h in enumerate(b.header)]]]]
        body = [[NOATTR, [cell(c, f"{where}, row {r + 1}, col {n + 1}") for n, c in enumerate(row)]]
                for r, row in enumerate(b.rows)]
        caption: list = [None, [_n("Plain", self.text(b.caption))] if b.caption else []]
        colspecs = [[_n("AlignDefault"), _n("ColWidthDefault")] for _ in range(ncols)]
        return _n("Table", [NOATTR, caption, colspecs, head, [[NOATTR, 0, [], body]], [NOATTR, []]])

    def image(self, b: ImageB, where: str) -> Node:
        where += " (image)"
        if b.png_base64 is None:
            if b.svg is not None:
                raise ProblemError(
                    422, "svg_not_supported", "SVG images need a PNG",
                    f"{where}: SVG cannot be embedded by the server. Rasterise it in the browser and "
                    "send it as png_base64 (alongside svg if you like).")
            raise ProblemError(422, "validation_error", "Invalid image", f"{where}: png_base64 is required.")
        if len(self.images) >= LIMITS.max_images:
            raise ProblemError(413, "payload_too_large", "Document too large",
                               f"{where}: more than {LIMITS.max_images} images.")
        png = decode_png(b.png_base64, where)  # svg, when also present, is ignored and never parsed
        self.images.append(png)
        self.alts.append(b.alt)
        if self.target == "docx":
            url = "data:image/png;base64," + base64.b64encode(png.data).decode()
        else:
            url = f"{self.img_prefix}_{len(self.images)}.png"
        return _n("Para", [_n("Image", [NOATTR, self.text(b.alt), [url, ""]])])


def build(doc: ExportDoc, api_version: list[int], target: str, img_prefix: str = "img") -> Built:
    if len(doc.blocks) > LIMITS.max_blocks:
        raise ProblemError(413, "payload_too_large", "Document too large",
                           f"Document has {len(doc.blocks)} blocks; limit is {LIMITS.max_blocks}.")
    bd = Builder(target, img_prefix)
    meta = {"title": _n("MetaInlines", bd.text(doc.title)),
            "lang": _n("MetaInlines", [_n("Str", doc.lang)])}
    blocks: list[Node] = []
    for i, b in enumerate(doc.blocks):
        blocks.extend(bd.block(b, i))
    ast = {"pandoc-api-version": api_version, "meta": meta, "blocks": blocks}
    return Built(ast, bd.maths, bd.images, bd.alts, "".join(bd.chars))
