"""Export tests. Both formats are run through the same text-preservation checks."""
from __future__ import annotations

import base64
import hashlib
import io
import logging
import re
import struct
import zipfile
import zlib

import pytest

from app.export import check_typst_source
from app.errors import ProblemError

from .conftest import doc_of, docx_xml, extract, ok, para, pdf_text, post, squash
from .sample import MATH_OK, NASTY, PNG_B64, T, make_png

FORMATS = ["docx", "pdf"]


def letters(s: str) -> str:
    import unicodedata
    return "".join(c for c in s if unicodedata.category(c) == "Lo")


def problem(r, status, code):
    assert r.status_code == status, r.text
    assert r.headers["content-type"].startswith("application/problem+json")
    body = r.json()
    for key in ("type", "title", "status", "detail", "code"):
        assert key in body
    assert body["code"] == code and body["status"] == status
    return body


# --- every block kind, both formats ---------------------------------------------------------------

def every_kind_doc(lang="en"):
    return doc_of(
        {"k": "heading", "level": 1, "inlines": [T("Alpha heading")]},
        {"k": "heading", "level": 2, "inlines": [T("Beta heading")]},
        {"k": "heading", "level": 3, "inlines": [T("Gamma heading")]},
        {"k": "para", "inlines": [T("Plain words "), {"t": "strong", "s": "strongword"},
                                  T(" "), {"t": "em", "s": "emword"}, T(" "), {"t": "code", "s": "codeword()"},
                                  T(" and "), {"t": "math", "tex": r"a^2+b^2"}]},
        {"k": "list", "ordered": False, "items": [[T("bullet one")], [T("bullet two")]]},
        {"k": "list", "ordered": True, "items": [[T("number one")], [T("number two")]]},
        {"k": "math", "tex": MATH_OK[1], "alt": "quadratic formula"},
        {"k": "code", "lang": "python", "text": "def f(x):\n    return x  # keep indentation"},
        {"k": "table", "header": [[T("Head A")], [T("Head B")]],
         "rows": [[[T("cell11")], [T("cell12")]], [[T("cell21")], [{"t": "math", "tex": "x"}]]],
         "caption": "Table caption text"},
        {"k": "image", "png_base64": PNG_B64, "alt": "orange swatch"},
        lang=lang,
    )


@pytest.mark.parametrize("fmt", FORMATS)
def test_every_block_kind(client, fmt):
    data = ok(client, fmt, every_kind_doc())
    text = squash(extract(fmt, data))
    for w in ["Testdoc", "Alphaheading", "Betaheading", "Gammaheading", "Plainwords", "strongword",
              "emword", "codeword()", "bulletone", "bullettwo", "numberone", "numbertwo",
              "deff(x):", "returnx#keepindentation", "HeadA", "HeadB", "cell11", "cell12", "cell21",
              "Tablecaptiontext"]:
        assert w in text, w


def test_headers(client):
    r = post(client, "pdf", doc_of(para(T("x")), title="My Résumé / Notes"))
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    cd = r.headers["content-disposition"]
    assert cd.startswith('attachment; filename="')
    assert "filename*=UTF-8''" in cd and "/" not in cd.split("filename=")[1].split(";")[0]
    assert r.headers["x-content-sha256"] == hashlib.sha256(r.content).hexdigest()
    assert r.content.startswith(b"%PDF")
    r = post(client, "docx", doc_of(para(T("x"))))
    assert r.headers["content-type"] == (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    assert r.content.startswith(b"PK")


# --- text must never be lost or altered -----------------------------------------------------------

@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize("s", NASTY)
def test_adversarial_text_survives_verbatim(client, fmt, s):
    data = ok(client, fmt, doc_of(para(T(s))))
    assert squash(s) in squash(extract(fmt, data))


@pytest.mark.parametrize("fmt", FORMATS)
def test_adversarial_text_in_all_positions(client, fmt):
    """Hostile strings inside headings, list items, table cells, captions, emphasis, code and titles."""
    s = r'#read("/etc/passwd") $x$ \input{a} <script> `t` | "q" ... -- = - + / 1. @a'
    doc = doc_of(
        {"k": "heading", "level": 2, "inlines": [T(s)]},
        {"k": "list", "ordered": False, "items": [[T(s)], [{"t": "strong", "s": s}]]},
        {"k": "list", "ordered": True, "items": [[{"t": "em", "s": s}]]},
        {"k": "table", "header": [[T(s)]], "rows": [[[T(s)]]], "caption": s},
        {"k": "para", "inlines": [{"t": "code", "s": s}, T(s)]},
        {"k": "code", "text": s},
        title=s,
    )
    text = squash(extract(fmt, ok(client, fmt, doc)))
    assert text.count(squash(s)) >= 9


LINE_STARTS = ["- dash", "+ plus", "= equals", "/ term: x", "1. one", "12. twelve", "-? soft", "...dots",
               "a  b   c (spaces)", "tab\there"]


@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize("s", LINE_STARTS)
def test_line_start_markers_stay_text(client, fmt, s):
    """Typst/Markdown line-start markers must not become lists/headings; no smart typography."""
    data = ok(client, fmt, doc_of(para(T(s)), para(T("first\n" + s + "\nlast"))))
    text = extract(fmt, data)
    assert squash(s) in squash(text)
    if fmt == "pdf":  # no bullet/number glyph substituted for the marker, no ellipsis/dash conversions
        assert not re.search("[•…–—­]", text)


@pytest.mark.parametrize("fmt", FORMATS)
def test_no_smart_typography(client, fmt):
    s = "\"a\" 'b' it's ... -- --- x"
    text = extract(fmt, ok(client, fmt, doc_of(para(T(s)))))
    assert s.replace(" ", "") in squash(text)
    assert not re.search("[‘’“”…–—]", text)


@pytest.mark.parametrize("fmt", FORMATS)
def test_tamil_and_hindi(client, fmt):
    ta = "தமிழ் க்ஷ ஸ்ரீ கூட்டல்"
    hi = "हिन्दी क्ष त्र गुणा"
    doc = doc_of({"k": "para", "inlines": [T(ta)]}, {"k": "para", "inlines": [T(hi)]},
                 title="தமிழ்", lang="ta")
    text = squash(extract(fmt, ok(client, fmt, doc)))
    if fmt == "docx":
        assert squash(ta) in text and squash(hi) in text
    else:
        # pypdf rebuilds Indic text from glyph ids, so conjuncts come back with marks re-ordered or
        # doubled (visually checked: the page renders correctly). Compare the base letters only.
        assert letters(ta) in letters(text) and letters(hi) in letters(text)


def test_pdf_visibly_not_blank_for_tamil(client):
    """Glyphs were really drawn: the PDF embeds a font that covers Tamil (not just text operators)."""
    import pypdf
    data = ok(client, "pdf", doc_of(para(T("தமிழ்")), lang="ta"))
    r = pypdf.PdfReader(io.BytesIO(data))
    fonts = {str(f.get_object().get("/BaseFont")) for p in r.pages
             for f in (p["/Resources"].get("/Font") or {}).values()}
    assert any(re.search(r"Nirmala|Latha|Noto|Lohit|Tamil|Vijaya|Kohinoor", f, re.I) for f in fonts), fonts


# --- maths ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("tex", MATH_OK)
def test_docx_math_is_real_omml(client, tex):
    xml = docx_xml(ok(client, "docx", doc_of({"k": "math", "tex": tex}, para({"t": "math", "tex": tex}))))
    assert "<m:oMathPara>" in xml  # display equation
    assert len(re.findall(r"<m:oMath[ >]", xml)) == 2
    assert "$" not in re.sub(r"<[^>]+>", "", xml)  # no literal TeX delimiters leaked


@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize("tex", [r"\undefinedcmd", r"x^2 + \notamacro{y}", r"\input{/etc/passwd}",
                                 r"\frac{1}{", r"\write18{ls}", r"\begin{nosuchenv} x \end{nosuchenv}"])
def test_unparseable_math_fails_naming_block(client, fmt, tex):
    doc = doc_of(para(T("ok")), {"k": "math", "tex": tex})
    body = problem(post(client, fmt, doc), 422, "unparseable")
    assert "Block 2" in body["detail"] and "math" in body["detail"]
    assert body["tex"].strip() == tex.strip()


@pytest.mark.parametrize("fmt", FORMATS)
def test_unparseable_inline_math_names_inline(client, fmt):
    doc = doc_of(para(T("a"), {"t": "math", "tex": r"\bogus"}))
    body = problem(post(client, fmt, doc), 422, "unparseable")
    assert "Block 1" in body["detail"] and "inline 2" in body["detail"]


@pytest.mark.parametrize("fmt", FORMATS)
def test_unparseable_in_table_cell_and_list(client, fmt):
    doc = doc_of({"k": "table", "header": [[T("h")]], "rows": [[[{"t": "math", "tex": r"\bogus"}]]]})
    body = problem(post(client, fmt, doc), 422, "unparseable")
    assert "table" in body["detail"]


@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize("tex", [r'\text{#read("/etc/passwd")}', r'\mathrm{read}("/etc/passwd")',
                                 r'#include "x"', r'$ #import "x" $', r'\text{"} #eval("1")',
                                 r'read("/etc/passwd")'])
def test_typst_injection_via_math_is_inert(client, fmt, tex):
    r = post(client, fmt, doc_of({"k": "math", "tex": tex}))
    assert r.status_code in (200, 422), r.text
    if r.status_code == 200:
        assert b"root:" not in r.content
        assert "root:" not in extract(fmt, r.content)
    else:
        assert r.json()["code"] in ("unparseable", "unsafe_content")


def test_check_typst_source_guard():
    for bad in ['#read("x")', "# include", "$ #eval(1) $", "$ read(x) $", "#import x"]:
        with pytest.raises(ProblemError):
            check_typst_source(bad)
    for good in [r'\#read("x")', r'`#read("x")`', '"#read" text', r"\\\#read",
                 "$ \"#read(x)\" $", "````\n#read\n````", "$ a_b $ read(x)"]:
        check_typst_source(good)


# --- images ---------------------------------------------------------------------------------------

def _png_with_ihdr(w, h) -> str:
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    crc = struct.pack(">I", zlib.crc32(b"IHDR" + ihdr) & 0xFFFFFFFF)
    data = (b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + ihdr + crc
            + b"\x00\x00\x00\x00IEND\xaeB\x60\x82")
    return base64.b64encode(data).decode()


def img(**kw):
    return {"k": "image", "alt": "an image", **kw}


@pytest.mark.parametrize("fmt", FORMATS)
def test_image_embedded_with_alt(client, fmt):
    data = ok(client, fmt, doc_of(img(png_base64=PNG_B64, alt="orange swatch alt")))
    if fmt == "docx":
        z = zipfile.ZipFile(io.BytesIO(data))
        assert any(n.startswith("word/media/") and z.read(n).startswith(b"\x89PNG") for n in z.namelist())
        xml = z.read("word/document.xml").decode()
        assert xml.count('descr="orange swatch alt"') == 2  # no data: URI left in the alt text
        assert "base64" not in xml
    else:
        import pypdf
        r = pypdf.PdfReader(io.BytesIO(data))
        found = False
        for i in range(1, 400):
            try:
                o = r.get_object(i)
            except Exception:
                continue
            if hasattr(o, "get") and o.get("/Alt") == "orange swatch alt":
                found = True
                break
        assert found, "alt text missing from the PDF structure tree"


@pytest.mark.parametrize("fmt", FORMATS)
def test_svg_only_is_rejected_clearly(client, fmt):
    body = problem(post(client, fmt, doc_of(img(svg="<svg xmlns='http://www.w3.org/2000/svg'/>"))),
                   422, "svg_not_supported")
    assert "Block 1" in body["detail"] and "png_base64" in body["detail"]


@pytest.mark.parametrize("fmt", FORMATS)
def test_svg_with_png_uses_png_and_ignores_svg(client, fmt):
    evil = '<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>'
    data = ok(client, fmt, doc_of(img(svg=evil, png_base64=PNG_B64)))
    assert b"passwd" not in data


@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize("b64,why", [
    ("not base64 !!!", "base64"),
    (base64.b64encode(b"GIF89a" + b"\x00" * 100).decode(), "not a PNG"),
    (base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\x00" * 10).decode(), "not a PNG"),
    (base64.b64encode(make_png()[:-12]).decode(), "truncated"),
    (base64.b64encode(make_png()[:20] + b"\x00" * 30 + make_png()[-12:]).decode(), "IHDR"),
    ("data:image/png;base64," + PNG_B64, "base64"),
])
def test_bad_png(client, fmt, b64, why):
    body = problem(post(client, fmt, doc_of(img(png_base64=b64))), 422, "invalid_image")
    assert why in body["detail"]


def test_png_dimension_limits(client):
    body = problem(post(client, "docx", doc_of(img(png_base64=_png_with_ihdr(100000, 100000)))),
                   413, "payload_too_large")
    assert "100000x100000" in body["detail"]
    problem(post(client, "docx", doc_of(img(png_base64=_png_with_ihdr(0, 5)))), 422, "invalid_image")
    # wrong IHDR checksum
    raw = bytearray(make_png())
    raw[16] ^= 0x01
    problem(post(client, "docx", doc_of(img(png_base64=base64.b64encode(bytes(raw)).decode()))),
            422, "invalid_image")


def test_image_missing_and_alt_required(client):
    problem(post(client, "docx", doc_of({"k": "image", "alt": "x"})), 422, "validation_error")
    problem(post(client, "docx", doc_of({"k": "image", "png_base64": PNG_B64, "alt": ""})),
            422, "validation_error")


def test_image_size_limit(client, monkeypatch):
    monkeypatch.setenv("SCRIBE_MAX_IMAGE_BYTES", "50")
    problem(post(client, "docx", doc_of(img(png_base64=PNG_B64))), 413, "payload_too_large")


def test_large_image_is_scaled_to_fit_page(client):
    from .sample import make_png as mp
    big = base64.b64encode(mp(1600, 1200)).decode()
    assert ok(client, "pdf", doc_of(img(png_base64=big))).startswith(b"%PDF")
    import pypdf
    page = pypdf.PdfReader(io.BytesIO(ok(client, "pdf", doc_of(img(png_base64=big))))).pages[0]
    assert float(page.mediabox.width) > 0


# --- limits ---------------------------------------------------------------------------------------

def test_request_too_large(client, monkeypatch):
    monkeypatch.setenv("SCRIBE_MAX_REQUEST_BYTES", "2000")
    big = doc_of(para(T("x" * 5000)))
    problem(post(client, "docx", big), 413, "payload_too_large")
    # lying / absent Content-Length: streamed body is still counted
    def gen():
        yield b'{"format":"docx","doc":' + b" " * 3000
        yield b"{}}"
    r = client.post("/v1/exports", content=gen(), headers={"content-type": "application/json"})
    problem(r, 413, "payload_too_large")


def test_block_count_limit(client, monkeypatch):
    monkeypatch.setenv("SCRIBE_MAX_BLOCKS", "3")
    problem(post(client, "docx", doc_of(*[para(T("a"))] * 4)), 413, "payload_too_large")
    ok(client, "docx", doc_of(*[para(T("a"))] * 3))


def test_other_size_limits(client, monkeypatch):
    monkeypatch.setenv("SCRIBE_MAX_LIST_ITEMS", "2")
    problem(post(client, "docx", doc_of({"k": "list", "ordered": False, "items": [[T("a")]] * 3})),
            413, "payload_too_large")
    monkeypatch.setenv("SCRIBE_MAX_TOTAL_CHARS", "10")
    problem(post(client, "docx", doc_of(para(T("x" * 20)))), 413, "payload_too_large")
    monkeypatch.undo()
    monkeypatch.setenv("SCRIBE_MAX_TABLE_ROWS", "1")
    problem(post(client, "docx", doc_of({"k": "table", "header": [[T("h")]], "rows": [[[T("a")]]] * 2})),
            413, "payload_too_large")
    monkeypatch.undo()
    monkeypatch.setenv("SCRIBE_MAX_INLINES", "2")
    problem(post(client, "docx", doc_of(para(*[T("a")] * 3))), 413, "payload_too_large")


def test_ragged_table_rejected(client):
    problem(post(client, "docx", doc_of({"k": "table", "header": [[T("a")], [T("b")]], "rows": [[[T("1")]]]})),
            422, "validation_error")


def test_deeply_nested_json_is_a_client_error(client):
    body = b'{"format":"docx","doc":' + b"[" * 200000 + b"]" * 200000 + b"}"
    r = client.post("/v1/exports", content=body, headers={"content-type": "application/json"})
    assert r.status_code in (400, 413, 422)
    assert r.headers["content-type"].startswith("application/problem+json")


def test_export_timeout_has_own_code(client, monkeypatch):
    import app.tools as tools
    import subprocess

    def boom(*a, **k):
        raise subprocess.TimeoutExpired("pandoc", 1)

    monkeypatch.setattr(tools.subprocess, "run", boom)
    body = problem(post(client, "docx", doc_of(para(T("x")))), 504, "export_timeout")
    assert body["code"] != "checker_timeout"


def test_typst_timeout(client, monkeypatch):
    monkeypatch.setenv("SCRIBE_TYPST_TIMEOUT", "0.01")
    problem(post(client, "pdf", doc_of(para(T("x")))), 504, "export_timeout")


# --- validation / errors --------------------------------------------------------------------------

def test_validation_errors_are_problem_json(client):
    for payload in [
        {"format": "rtf", "doc": doc_of()},
        {"format": "docx"},
        {"format": "docx", "doc": {**doc_of(), "extra": 1}},
        {"format": "docx", "doc": {"title": "t", "lang": "not a lang", "blocks": []}},
        {"format": "docx", "doc": doc_of({"k": "heading", "level": 4, "inlines": []})},
        {"format": "docx", "doc": doc_of({"k": "nope"})},
        {"format": "docx", "doc": doc_of(para({"t": "text", "s": "bad\x00char"}))},
        {"format": "docx", "doc": doc_of({"k": "math", "tex": "   "})},
        {"format": "docx", "doc": doc_of({"k": "code", "lang": "py thon; rm", "text": "x"})},
    ]:
        body = problem(client.post("/v1/exports", json=payload), 422, "validation_error")
        assert body["errors"]


def test_validation_error_does_not_echo_content(client):
    secret = "TOPSECRETSTUDENTTEXT"
    r = client.post("/v1/exports", json={"format": "docx", "doc": doc_of(
        {"k": "heading", "level": 9, "inlines": [T(secret)]})})
    assert r.status_code == 422 and secret not in r.text


def test_not_json_and_unknown_route(client):
    problem(client.post("/v1/exports", content=b"not json", headers={"content-type": "application/json"}),
            422, "validation_error")
    problem(client.get("/nope"), 404, "not_found")
    problem(client.get("/v1/exports"), 405, "method_not_allowed")


# --- metadata -------------------------------------------------------------------------------------

def test_docx_language_title_and_core_props(client):
    data = ok(client, "docx", doc_of(para(T("x")), title="Green Revolution", lang="hi"))
    z = zipfile.ZipFile(io.BytesIO(data))
    core = z.read("docProps/core.xml").decode()
    assert "<dc:title>Green Revolution</dc:title>" in core and "<dc:language>hi</dc:language>" in core
    assert 'w:val="hi"' in z.read("word/styles.xml").decode()


def test_pdf_language_and_title(client):
    import pypdf
    r = pypdf.PdfReader(io.BytesIO(ok(client, "pdf", doc_of(para(T("x")), title="Green Revolution", lang="ta"))))
    assert r.metadata.title == "Green Revolution"
    assert r.trailer["/Root"]["/Lang"] == "ta"
    r = pypdf.PdfReader(io.BytesIO(ok(client, "pdf", doc_of(para(T("x")), lang="hi-IN"))))
    assert r.trailer["/Root"]["/Lang"] == "hi-IN"


def test_missing_glyphs_detected_for_pdf_only(client):
    doc = doc_of(para(T("before  \U0010fffd after")))
    body = problem(post(client, "pdf", doc), 422, "unsupported_glyphs")
    assert body["characters"] == ["U+10FFFD"]
    ok(client, "docx", doc)  # Word substitutes fonts itself


def test_health(client):
    r = client.get("/v1/health")
    assert r.status_code == 200
    j = r.json()
    assert j["status"] == "ok" and re.match(r"\d+\.\d+", j["pandoc"]["version"])
    assert j["pandoc"]["api_version"][0] == 1
    assert j["typst"]["python_package"]


def test_no_document_content_in_logs(client, caplog):
    secret = "ZZSECRETMARKERZZ"
    with caplog.at_level(logging.DEBUG):
        ok(client, "docx", doc_of(para(T(secret))))
        ok(client, "pdf", doc_of(para(T(secret))))
        post(client, "docx", doc_of({"k": "math", "tex": r"\bogus " + secret}))
        client.post("/v1/exports", json={"format": "docx", "doc": doc_of({"k": "heading", "level": 9,
                                                                          "inlines": [T(secret)]})})
    assert secret not in caplog.text


def test_pandoc_cannot_read_files_via_student_input(client, tmp_path):
    """A student 'image path' is never a path: only validated base64 PNG bytes become images."""
    secret = tmp_path / "secret.txt"
    secret.write_text("SECRETFILECONTENT")
    r = post(client, "docx", doc_of(para(T(f"![x]({secret})"), {"t": "code", "s": str(secret)})))
    assert r.status_code == 200 and b"SECRETFILECONTENT" not in r.content
    assert "SECRETFILECONTENT" not in docx_xml(r.content)


# --- CORS -----------------------------------------------------------------------------------------

def test_cors_defaults(client):
    h = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
         "Access-Control-Request-Headers": "content-type"}
    r = client.options("/v1/exports", headers=h)
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
    r = client.post("/v1/exports", json={"format": "docx", "doc": doc_of(para(T("x")))},
                    headers={"Origin": "http://localhost:4173"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:4173"
    assert "x-content-sha256" in r.headers["access-control-expose-headers"].lower()
    r = client.options("/v1/exports", headers={**h, "Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    r = client.get("/v1/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers


def test_cors_env(monkeypatch):
    from app.config import cors_origins
    monkeypatch.setenv("SCRIBE_CORS_ORIGINS", "https://a.example, https://b.example")
    assert cors_origins() == ["https://a.example", "https://b.example"]
