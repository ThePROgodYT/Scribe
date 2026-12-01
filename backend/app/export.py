"""Export orchestration: validated doc -> pandoc JSON AST -> docx (pandoc) or typst -> pdf."""
from __future__ import annotations

import json
import hashlib
import re
import secrets
import tempfile
import threading
import unicodedata
import zipfile
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from urllib.parse import quote

from . import tools
from .ast_build import Built, MathRef, build
from .config import LIMITS
from .errors import ProblemError, unparseable
from .glyphs import missing_glyphs
from .models import ExportDoc

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
PDF_TYPE = "application/pdf"


slots = threading.BoundedSemaphore(LIMITS.max_concurrent)  # exports at once, whoever asks: /v1 and /api/v1


@dataclass
class Result:
    data: bytes
    content_type: str
    ext: str


def filename(title: str, ext: str) -> tuple[str, str]:
    """Plain ASCII, and percent-encoded UTF-8: nothing of the title can end the header, or be a path."""
    ascii_ = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_).strip("-._")[:60] or "document"
    return f"{slug}.{ext}", f"{quote(title[:80].strip() or 'document')}.{ext}"


def download_headers(title: str, res: Result) -> dict[str, str]:
    plain, utf8 = filename(title, res.ext)
    return {
        "Content-Disposition": f'attachment; filename="{plain}"; filename*=UTF-8\'\'{utf8}',
        "X-Content-SHA256": hashlib.sha256(res.data).hexdigest(),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    }


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def _math_failures(log_path: Path, maths: list[MathRef]) -> list[MathRef]:
    """Pandoc logs CouldNotConvertTeXMath when it falls back to literal TeX. Map those back to blocks."""
    if not log_path.exists():
        return []
    try:
        entries = json.loads(log_path.read_text(encoding="utf-8") or "[]")
    except ValueError:
        return []
    failed: list[MathRef] = []
    for e in entries:
        if e.get("type") != "CouldNotConvertTeXMath":
            continue
        tex = _norm(str(e.get("contents", "")))
        ref = next((m for m in maths if _norm(m.tex) == tex and m not in failed), None)
        failed.append(ref or MathRef("a math expression", str(e.get("contents", ""))))
    return failed


def _raise_math(failed: list[MathRef]) -> None:
    first = failed[0]
    raise unparseable(first.where, first.tex,
                      blocks=[{"where": m.where, "tex": m.tex[:200]} for m in failed])


def _pandoc(args: list[str], built: Built, td: Path, what: str) -> tuple[list[MathRef], bytes]:
    log = td / "pandoc-log.json"
    payload = json.dumps(built.ast, ensure_ascii=False).encode("utf-8")
    cmd = [tools.pandoc_path(), "--sandbox", "-f", "json", "--log", str(log), *args]
    r = tools.run(cmd, cwd=td, timeout=LIMITS.pandoc_timeout, what="Pandoc", stdin=payload)
    failed = _math_failures(log, built.maths)
    if failed:
        _raise_math(failed)
    if r.returncode != 0:
        # stderr can quote student text; keep it out of the response and the logs.
        raise ProblemError(500, "export_failed", "Export failed", f"Pandoc exited with status {r.returncode}.")
    return failed, r.stdout


# --- DOCX -----------------------------------------------------------------------------------------

_DATA_DESCR = re.compile(r'(<wp:docPr descr=")([^"]*)(".*?<pic:cNvPr descr=")data:image/png;base64,[A-Za-z0-9+/=]+(")',
                         re.S)
_OMATH = re.compile(r"<m:oMath[ >]")


def _post_docx(data: bytes, nmath: int) -> bytes:
    zin = zipfile.ZipFile(BytesIO(data))
    out = BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            blob = zin.read(info.filename)
            if info.filename == "word/document.xml":
                xml = blob.decode("utf-8")
                if len(_OMATH.findall(xml)) < nmath:
                    raise ProblemError(422, "unparseable", "Maths could not be converted",
                                       "A math expression was not converted to a Word equation; "
                                       "nothing was exported.")
                # pandoc copies the data: URI into the picture's own descr; use the alt text instead.
                xml = _DATA_DESCR.sub(r"\1\2\3\2\4", xml)
                blob = xml.encode("utf-8")
            zout.writestr(info, blob)
    return out.getvalue()


def export_docx(doc: ExportDoc) -> Result:
    _, api = tools.pandoc_info()
    built = build(doc, api, "docx")
    with tempfile.TemporaryDirectory(prefix="scribe-export-") as d:
        td = Path(d)
        out = td / "out.docx"
        _pandoc(["-t", "docx", "-o", str(out)], built, td, "Pandoc")
        return Result(_post_docx(out.read_bytes(), len(built.maths)), DOCX_TYPE, "docx")


# --- PDF ------------------------------------------------------------------------------------------

_DENY = (r"(?:read|include|import|eval|json|csv|yaml|toml|xml|cbor|plugin|bibliography|regex|panic|assert|"
         r"query|state|counter|context)")
_HASH_CALL = re.compile(r"#\s*" + _DENY + r"\b")
# What pandoc writes for \; \! and \qquad: a literal em length and nothing else.
_MATH_SPACE = re.compile(r"#h\(-?\d+(?:\.\d+)?em\)")
_MATH_CALL = re.compile(r"(?<![\w.])" + _DENY + r"\b")


def check_typst_source(src: str) -> None:
    """Defence in depth. Pandoc escapes student text, but refuse to compile anything that smells of
    file access or code evaluation outside raw/string literals. (Images are only ever the img<N>.png
    files we wrote into the compile root, which contains nothing else.)"""
    i, n = 0, len(src)
    normal: list[str] = []
    math: list[str] = []
    cur = normal
    while i < n:
        c = src[i]
        if c == "\\":
            cur.append("\x00")  # escaped pair: inert
            i += 2
        elif c == "`":
            k = 1
            while i + k < n and src[i + k] == "`":
                k += 1
            end = src.find("`" * k, i + k)
            i = n if end == -1 else end + k  # raw text is inert
        elif c == '"':
            j = i + 1
            while j < n and src[j] != '"':
                j += 2 if src[j] == "\\" else 1
            cur.append('""')  # string literals are inert
            i = j + 1
        elif c == "$":
            cur = math if cur is normal else normal
            i += 1
        else:
            cur.append(c)
            i += 1
    text, mtext = "".join(normal), _MATH_SPACE.sub(" ", "".join(math))
    if "#" in mtext or _MATH_CALL.search(mtext) or _HASH_CALL.search(text):
        raise ProblemError(422, "unsafe_content", "Content cannot be exported safely",
                           "The generated typesetting source contained a disallowed construct; "
                           "nothing was exported.")


def _image_calls(src: str, built: Built, token: str) -> str:
    """Give each image its alt text (PDF/UA needs it) and a size that fits the page.

    Pandoc's typst writer omits alt text and any size. The alt text reaches Typst through
    `sys.inputs` (plain strings), never through the markup. The names carry a per-request random token,
    so student text cannot contain a line that matches."""
    for n, png in enumerate(built.images, 1):
        old = f'#box(image("{token}_{n}.png"))'
        if src.count(old) != 1:
            raise ProblemError(500, "export_failed", "PDF typesetting failed", "Image placement failed.")
        w_pt, h_pt = png.width * 0.75, png.height * 0.75  # 96 dpi
        scale = min(1.0, 400 / w_pt, 560 / h_pt)
        new = f'#box(image("{token}_{n}.png", alt: sys.inputs.alt{n}, width: {w_pt * scale:.1f}pt))'
        src = src.replace(old, new)
    return src


def _no_default_region(src: str) -> str:
    """Pandoc's typst template defaults the region to "US", giving e.g. lang "ta-US". When the caller
    gave no region, remove it so the PDF language is exactly what was asked for."""
    start = src.find("#show: doc => conf(")
    end = src.find("\n  doc,\n)", start) if start >= 0 else -1
    if start < 0 or end < 0 or "region:" in src[start:end]:
        return src
    return src[:end] + "\n  region: none," + src[end:]


def export_pdf(doc: ExportDoc) -> Result:
    _, api = tools.pandoc_info()
    token = "i" + secrets.token_hex(8)
    built = build(doc, api, "pdf", token)
    gone = missing_glyphs(built.text)
    if gone:
        shown = ", ".join(f"U+{ord(c):04X}" for c in gone[:10])
        raise ProblemError(
            422, "unsupported_glyphs", "No installed font can draw some characters",
            f"No font available to the PDF engine has glyphs for {len(gone)} character(s) ({shown}). "
            "Export to DOCX instead, or install a font covering this script on the server.",
            characters=[f"U+{ord(c):04X}" for c in gone[:50]])
    with tempfile.TemporaryDirectory(prefix="scribe-export-") as d:
        td = Path(d)
        for n, png in enumerate(built.images, 1):
            (td / f"{token}_{n}.png").write_bytes(png.data)
        _, typ = _pandoc(["-s", "-t", "typst", "-V", "papersize=a4"], built, td, "Pandoc")
        src = typ.decode("utf-8").replace("\r\n", "\n")  # pandoc.exe writes CRLF on Windows
        check_typst_source(src)
        src = _image_calls(_no_default_region(src), built, token)
        inputs = {f"alt{n}": " ".join(a.split()) for n, a in enumerate(built.alts, 1)}
        pdf = tools.run_typst(td, src, inputs)
    return Result(pdf, PDF_TYPE, "pdf")


def export(doc: ExportDoc, fmt: str) -> Result:
    return export_docx(doc) if fmt == "docx" else export_pdf(doc)
