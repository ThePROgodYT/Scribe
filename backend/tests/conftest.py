from __future__ import annotations

import hashlib
import io
import os
import re
import zipfile

os.environ["SCRIBE_ENV_FILE"] = ""  # a developer's own backend/.env never reaches the tests

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests import pg


def pytest_report_header() -> list[str]:
    return pg.not_tested()


def pytest_terminal_summary(terminalreporter) -> None:  # -q hides the header
    terminalreporter.section("not tested")
    for line in pg.not_tested():
        terminalreporter.write_line(line)


@pytest.fixture(scope="session")
def client() -> TestClient:
    return TestClient(app, raise_server_exceptions=False)


def post(client: TestClient, fmt: str, doc: dict, **kw):
    return client.post("/v1/exports", json={"format": fmt, "doc": doc}, **kw)


def doc_of(*blocks: dict, title: str = "Test doc", lang: str = "en") -> dict:
    return {"title": title, "lang": lang, "blocks": list(blocks)}


def para(*inlines: dict) -> dict:
    return {"k": "para", "inlines": list(inlines)}


def ok(client, fmt, doc) -> bytes:
    r = post(client, fmt, doc)
    assert r.status_code == 200, r.text
    assert r.headers["x-content-sha256"] == hashlib.sha256(r.content).hexdigest()
    return r.content


@pytest.fixture(scope="session", params=pg.MAJORS, ids=[f"pg{m}" for m in pg.MAJORS])
def pg_server(request) -> pg.Server:
    return pg.server(request.param)


@pytest.fixture
def db(pg_server):
    """A freshly migrated database of its own."""
    it = pg.Db(pg_server, pg_server.clone())
    yield it
    it.drop()


# --- text extraction ----------------------------------------------------------------------------

_CTRL = re.compile(r"[\x00-\x1f\x7f]")
_WS = re.compile(r"\s+")


def squash(s: str) -> str:
    """Drop control characters (pypdf emits some for Indic shaping) and all whitespace."""
    return _WS.sub("", _CTRL.sub("", s))


def docx_xml(data: bytes) -> str:
    return zipfile.ZipFile(io.BytesIO(data)).read("word/document.xml").decode("utf-8")


def docx_text(data: bytes) -> str:
    import html
    xml = docx_xml(data)
    return html.unescape("".join(re.findall(r"<(?:w|m):t(?: [^>]*)?>([^<]*)</(?:w|m):t>", xml)))


def pdf_text(data: bytes) -> str:
    import pypdf
    return "\n".join(p.extract_text() for p in pypdf.PdfReader(io.BytesIO(data)).pages)


def extract(fmt: str, data: bytes) -> str:
    return docx_text(data) if fmt == "docx" else pdf_text(data)
