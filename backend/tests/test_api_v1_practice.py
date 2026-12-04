"""Exports, oral defence, knowledge graph, rate limits, one's own data and closing an account, over HTTP on a real PostgreSQL 16, a real Node,
Pandoc and Typst. One database for the file, new users per test."""
from __future__ import annotations

import hashlib
import io
import json
import logging
import re

import tempfile
import threading
import zipfile
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest

from app import export, tools
from app.api_v1 import account_routes, compile_routes, document_routes, exam_routes, export_routes, limits, practice, practice_routes, routes
from app.api_v1.compiler import HOME, Compiler
from app.api_v1.errors import ApiError
from app.api_v1.limits import Limiter, Rule
from app.api_v1.models import Base
from app.api_v1.routes import Api
from app.api_v1.settings import Settings, SettingsError
from app.main import app
from tests import pg
from tests.conftest import docx_text, docx_xml, pdf_text, squash
from tests.kit import Kit
from tests.test_api_v1_compiler import AMBIGUOUS, CORRECT, GOLDEN, MANIFEST, NODE, ROOT, WRONG, StandIn, Student, fake, lines, refused
from tests.test_api_v1_documents import NOWHERE
from tests.tokens_kit import bearer, settings

pytestmark = pytest.mark.skipif(not NODE, reason="Node is not installed: the compiler was NOT tested")
PHYSICS = next(d for d in GOLDEN["documents"] if d["id"] == "physics-6")["steps"][0]["text"]
CONFLICT = next(d for d in GOLDEN["documents"] if d["id"] == "physics-10")["steps"][0]["text"]
CODE = next(s["text"] for d in GOLDEN["documents"] if d["subject"] == "computer-science" for s in d["steps"] if s["kind"] == "dictation")
CODE_RIGHT = CODE.replace("low is less than high", "low is less than or equal to high")  # the demo's own has a bug, which its tests find
MUSIC = next(s["text"] for d in GOLDEN["documents"] if d["subject"] == "music" for s in d["steps"] if s["kind"] == "dictation")
WRITING = next(s["text"] for d in GOLDEN["documents"] if d["subject"] == "humanities" for s in d["steps"] if s["kind"] == "dictation")



@pytest.fixture(scope="module")
def db(pg_server):
    it = pg.Db(pg_server, pg_server.clone())
    yield it
    it.drop()


@pytest.fixture(scope="module")
def kit(tmp_path_factory):
    return Kit(tmp_path_factory.mktemp("trust"))


@pytest.fixture(scope="module")
def api(db, kit):
    made = app.state.api_v1 = Api(settings(database_url=db.app_url, compiler_url=db.compiler_url, eraser_url=db.eraser_url), pool_size=12, provider=StandIn())
    app.state.trust = kit.svc
    yield made
    made.close()
    app.state.api_v1 = app.state.trust = None


class Person(Student):
    def at(self, verb: str, path: str, body=None, key: str | None = "new"):
        """Anywhere in /api/v1."""
        h = {**bearer(self.id), **({"Idempotency-Key": str(uuid4()) if key == "new" else key} if verb == "POST" and key else {})}
        return self.c.request(verb, f"/api/v1{path}", headers=h, **({} if body is None else {"json": body}))

    def good(self, verb: str, path: str, body=None, status: int | None = None, **kw) -> dict:
        r = self.at(verb, path, body, **kw)
        assert r.status_code in ((status,) if status else (200, 201)), r.text
        return r.json()

    def export(self, d, fmt: str, **kw):
        return self.at("POST", f"/documents/{d['id']}/export", {"base_version": d["version"], "format": fmt, **kw}, key=None)

    def defend(self, d) -> dict:
        return self.good("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}, 201)

    def answer(self, s, question: str, text: str, language="en", **kw) -> dict:
        return self.good("POST", f"/defence/{s['id']}/answers", {"question": question, "text": text, "language": language}, **kw)

    def agree(self) -> dict:
        return self.good("POST", "/me/knowledge/consent", {"granted": True, "notice_version": practice.NOTICE["version"]}, key=None)

    def node(self, label: str, **kw) -> dict:
        out = self.good("POST", "/me/knowledge/nodes", {"label": label, **kw})
        return next(n for n in out["nodes"] if n["id"] == out["id"])

    def keep(self, doc, **kw) -> dict:
        return self.good("POST", "/me/knowledge/evidence", {"document_id": doc["id"], **kw})

    def graph(self) -> dict:
        return self.good("GET", "/me/knowledge")


@pytest.fixture
def ann(api):
    return Person()


@pytest.fixture
def bea(api):
    return Person()


def rows_of(db, user) -> int:
    return sum(db.admin(f"select count(*) from {t.fullname} where {'id' if t.name == 'users' else 'user_id' if 'user_id' in t.c else 'examiner_id'} = '{user.id}'")[0][0] for t in Base.metadata.tables.values())


# --- the renderers -------------------------------------------------------------------------------------------------------

def test_the_renderers_are_made_of_the_sources_that_are_here_and_have_no_way_out():
    assert {f for f in MANIFEST["render_sources"] if not f.startswith("web/node_modules/")} == {
        "backend/compiler/doors.ts", "backend/compiler/render.ts", *(f"web/src/core/doc/{x}.ts" for x in ("html", "index", "latex", "markdown", "safe"))}  # nothing is forked
    if (ROOT / "web" / "node_modules" / "katex").is_dir():
        made_of = "".join(f"{f}\n{lines(ROOT / f)}\n" for f in MANIFEST["render_sources"])
        assert hashlib.sha256(made_of.encode()).hexdigest() == MANIFEST["render_source_hash"], "run: node backend/compiler/build.mjs"
    code = lines(HOME / "render.generated.mjs")
    assert hashlib.sha256(code.encode()).hexdigest() == MANIFEST["render_sha256"]
    namespaces = ("http://www.w3.org/1998/Math/MathML", "http://www.w3.org/2000/svg", "http://www.w3.org/1999/xhtml")
    for n in namespaces:
        code = code.replace(n, "")
    code = code.replace("parser.fetch()", "").replace("this.gullet.fetch()", "")  # KaTeX's own method: the next token
    for word in ("import ", "import(", "require(", '"node:', "'node:", "XMLHttpRequest(", "new WebSocket", "http://", "https://", "eval(", "new Function", "child_process"):
        assert not [x for x in code.splitlines() if word in x and not x.lstrip().startswith(("//", "*", "/*"))], word
    assert not [x for x in code.splitlines() if re.search(r"(?<![.\w])fetch\(", x) and not re.match(r"\s*(fetch\(\) \{|//|\*)", x)]


def test_the_subjects_with_rules_are_the_ones_the_worker_has():
    assert {m for m in re.findall(r"subject: '([a-z-]+)'", lines(HOME / "defence.ts"))} == set(practice.DEFENCE_SUBJECTS)


# --- 404 for what is not mine, on every route ----------------------------------------------------------------------------------

ROUTES = {  # path after /documents/{doc} -> body
    ("POST", "/compile"): {}, ("POST", "/validate"): {}, ("GET", "/compilation"): None, ("POST", "/lock"): {"on": True}, ("POST", "/objects/{obj}/edit"): {"text": "delete it"},
    ("POST", "/objects/{obj}/answer"): {"reading": 1}, ("GET", "/objects/{obj}/speech"): None, ("GET", "/objects/{obj}/provenance"): None, ("GET", "/transformations"): None,
    ("POST", "/polish"): {}, ("POST", "/transformations/{tid}/decision"): {"decision": "accept"}, ("POST", "/objects/{obj}/ai"): {"send_to_ai": True},
    ("POST", "/words"): {"text": "x", "language": "en"}, ("POST", "/export"): {"format": "html"}, ("POST", "/defence"): {}, ("GET", "/defence"): None,
}


@pytest.mark.parametrize("provider", [True, False], ids=["with an AI", "without"])
def test_every_route_answers_the_same_404_for_what_is_not_mine(ann, bea, api, kit, provider):
    """The compiler's routes, the words, the export and the defence: the document of another, of nobody, and misspelt; and no 503 or 422 in front of it."""
    here = {(m, r.path.removeprefix("/api/v1/documents/{doc}")) for x in (compile_routes, export_routes, practice_routes) for r in x.router.routes
            for m in r.methods if r.path.startswith("/api/v1/documents/{doc}/")}
    assert here | {("POST", "/words")} == set(ROUTES)
    d = ann.new("mathematics", "wibble flarp")
    obj = d["objects"][0]["id"]
    was, api.provider = api.provider, StandIn() if provider else None
    try:
        for (verb, path), body in ROUTES.items():
            want = bea.at("GET", f"/documents/{NOWHERE}").json()
            for doc in (d["id"], NOWHERE, "x", d["id"].upper()):
                r = bea.at(verb, f"/documents/{doc}{path.format(obj=obj, tid='polish-1')}", None if body is None else {**body, **({"base_version": 1} if verb == "POST" else {})})
                assert (r.status_code, r.json()) == (404, want), (path, doc, r.text)
        for other in (NOWHERE, "x"):  # an object that is not there, in a document that is mine: before the yes, and before whether there is an AI
            refused(ann.at("POST", f"/documents/{d['id']}/objects/{other}/ai", {"base_version": d["version"], "send_to_ai": False}), 404, "not_found")
        refused(ann.at("POST", f"/documents/{d['id']}/objects/{obj}/ai", {"base_version": d["version"], "send_to_ai": False}), 422, "validation_error")
        s, *_ = kit.live()
        try:
            refused(ann.at("POST", f"/documents/{d['id']}/objects/{obj}/ai", {"base_version": d["version"], "send_to_ai": True}), 403, "policy_forbidden")
            refused(bea.at("POST", f"/documents/{d['id']}/objects/{obj}/ai", {"base_version": d["version"], "send_to_ai": True}), 404, "not_found")
        finally:
            kit.clock.forward(10 * 3600_000)  # its time is up
        r = ann.at("POST", f"/documents/{d['id']}/objects/{obj}/ai", {"base_version": d["version"], "send_to_ai": True})
        assert r.json()["code"] == "ai_unavailable" and r.json()["reason"] == ("no_api_key" if not provider else "no_valid_candidates")
    finally:
        api.provider = was


# --- exports --------------------------------------------------------------------------------------------------------------------

TEXTS = ("latex", "html", "markdown")


def test_a_docx_with_real_equations_and_a_pdf(ann):
    d = ann.new("mathematics", CORRECT)
    r = ann.export(d, "docx", appendix=True)
    assert r.status_code == 200 and r.headers["content-type"] == export.DOCX_TYPE and r.headers["cache-control"] == "no-store"
    assert r.headers["content-disposition"].startswith('attachment; filename="Motion.docx"') and r.headers["x-content-sha256"] == hashlib.sha256(r.content).hexdigest()
    xml, text = docx_xml(r.content), docx_text(r.content)
    assert len(re.findall(r"<m:oMath[ >]", xml)) >= 4 and text.count("[Verified. By the deterministic check") == 3 and "[Unchecked.]" in text
    assert "4 objects: 3 Verified, 0 Consistent, 1 Unchecked, 0 Conflict, 0 Invalid." in text and "No fact was checked" in text and "nothing was submitted" in text
    assert squash(CORRECT) in squash(text) and "T1" in text and text.index("The original words") > text.index("What was checked")
    r = ann.export(d, "pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF-")
    text = pdf_text(r.content)
    assert "Verified" in text and "Unchecked" in text and "The original words" not in text


@pytest.mark.parametrize("subject,words", [("physics", PHYSICS), ("computer-science", CODE), ("music", MUSIC), ("humanities", WRITING), ("chemistry", "Sodium. வணக்கம் 🎵")])
def test_every_subject_as_text_and_docx(ann, subject, words):
    d = ann.new(subject, words, lock=False)
    for fmt in TEXTS:
        r = ann.export(d, fmt, appendix=True)
        assert r.status_code == 200, r.text
        assert r.headers["x-content-type-options"] == "nosniff" and r.headers["content-disposition"].startswith("attachment;")
        assert all(WORD in r.text for WORD in {export_routes.WORD[o["validation"]["verdict"]] for o in d["objects"]})
        assert ("sandbox" in r.headers.get("content-security-policy", "")) is (fmt == "html")
    assert ann.export(d, "docx").status_code == 200
    if subject == "physics":
        said = ann.export(d, "markdown").text
        assert "Diagram, as text" in said and "Graph of" in said and said.count("| ") > 20 and said.index("[") < said.index("What was checked")


def test_conflicts_hand_edits_open_questions_and_uncompiled_words_are_said(ann):
    d = ann.new("mathematics", WRONG)
    said = ann.export(d, "markdown").text
    assert "Conflict. The derivative of this result is" in said and "1 Conflict" in said and "1 question of SCRIBE not answered" in said
    d = ann.add(d, "by hand")
    d = ann.say(d, "y equals 3")
    said = ann.export(d, "markdown").text
    assert "Made or changed by hand, and not checked" in said and "1 piece of the student&#39;s words not compiled" in said.replace("'", "&#39;") and "changed after it was last compiled" in said
    d2 = ann.doc()
    assert "This document has no objects." in ann.export(d2, "html").text and "no check has run" in ann.export(d2, "html").text
    refused(ann.export(d, "html") if ann.say(d, "x") else None, 409, "stale_base")


def test_what_is_held_is_never_in_the_file_and_what_was_changed_says_so(ann, api):
    text = next(s["text"] for x in GOLDEN["documents"] if x["subject"] == "humanities" for s in x["steps"] if "many farmers" in s["text"].lower())
    for lock in (True, False):
        d = ann.new("humanities", text, lock=lock)
        out = ann.to(d, "polish")
        items = ann.see(out["document"], "transformations")["items"]
        held = [x for x in items if x["status"] == "held" and x["what"] == "wording"]
        assert held
        for fmt in TEXTS:
            said = ann.export(out["document"], fmt, appendix=True).text
            assert not any(x["after"] in said for x in held if x["after"] not in text), fmt  # not as the student's, and not as anything
            assert f"{len([x for x in items if x['status'] == 'held'])} proposed change" in said
            if not lock:
                applied = [x for x in items if x["status"] == "applied" and x["what"] == "wording"]
                assert applied and "T2, applied; by" in said and "not the student" in said
    d = ann.new("mathematics", "wibble flarp two")
    api.provider.answer = [{"ast": {"k": "div", "num": {"k": "sym", "name": "q"}, "den": {"k": "num", "v": 77}}}]
    d = ann.to(d, f"objects/{d['objects'][0]['id']}/ai", send_to_ai=True)["document"]
    for fmt in TEXTS:
        said = ann.export(d, fmt, appendix=True).text
        assert "1 proposed change still held" in said and "not part of this document" in said and "77" not in said
    tid = next(x["id"] for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")
    d = ann.to(d, f"transformations/{tid}/decision", decision="accept", reading=1)["document"]
    said = ann.export(d, "markdown").text
    assert "77" in said and "An AI suggested this, and the student picked it. Nothing has checked it." in said and "Verified." not in said


HOSTILE = ["\\input{/etc/passwd} \\write18{calc}", "#read(\"/etc/passwd\") #include \"x\" @cite <label> $x$", "![x](file:///etc/passwd) [a](javascript:alert(1)) <script>alert(1)</script>",
           "```{=html}\n<script>\n```", "\\end{document} ^^5cinput x", "---\ntitle: x\n...\n\n!include secret", "{{ 7*7 }} ${7*7} <%= x %> `id`", "a\x07b\x0c", "\\(\\input{x}\\) $$\\input{x}$$ ~ & % # _"]


def test_hostile_text_stays_text_in_every_format(ann):
    d = ann.doc(title='../../x\\.."; y=<b>', words="\n".join(HOSTILE))
    for text in HOSTILE:
        d = ann.add(d, text)
    d = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "code", "payload": {"language": 'x" onload=1', "code": "\n".join(HOSTILE)}})
    for tex in ("\\input{/etc/passwd}", "\\write18{calc}", "x^^5cinput", "\\href{javascript:1}{x}", "\\def\\x{\\x}\\x", "$ \\end{document}", "\\includegraphics{/etc/passwd}"):
        d = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "equation", "payload": {"latex": tex}})
    n = 7
    for fmt in TEXTS:
        r = ann.export(d, fmt, appendix=True)
        assert r.status_code == 200, r.text
        name = r.headers["content-disposition"]
        assert re.fullmatch(r"attachment; filename=\"[A-Za-z0-9._-]+\"; filename\*=UTF-8''[A-Za-z0-9._~%-]+", name.replace("/", "")) and "\n" not in name, name
        if fmt != "html":
            assert int(r.headers["x-scribe-typed-equations"]) == n  # as they were typed, and not as TeX
    tex = ann.export(d, "latex", appendix=True).text
    body = tex[tex.index("\\begin{document}"):]
    for word in ("\\input", "\\write", "\\href", "\\def", "\\includegraphics", "^^"):
        assert word not in body, word
    assert body.count("\\end{document}") == 1
    html = ann.export(d, "html", appendix=True).text
    assert "<script" not in html and "javascript:" not in re.sub(r">[^<]*<", "><", html) and "onload" not in re.sub(r">[^<]*<", "><", html)
    md = ann.export(d, "markdown", appendix=True).text
    assert "<script" not in re.sub(r"^(`{3,})[^\n]*\n.*?^\1$", "", md, flags=re.S | re.M) and "&lt;script&gt;" in md  # outside of code blocks
    # a real equation or nothing: the object is named, and its TeX is not quoted
    r = ann.export(d, "docx")
    refused(r, 422, "unparseable")
    bad = {o["id"] for o in d["objects"] if o["kind"] == "equation"}
    assert r.json()["object_ids"] and set(r.json()["object_ids"]) <= bad and "passwd" not in r.text
    for o in [o for o in d["objects"] if o["kind"] == "equation"]:
        d = ann.ok("DELETE", f"/{d['id']}/objects/{o['id']}?base_version={d['version']}")
    r = ann.export(d, "docx", appendix=True)
    assert r.status_code == 200 and squash("\\input{/etc/passwd} \\write18{calc}") in squash(docx_text(r.content)) and "�" in docx_text(r.content)
    assert "shown as �" in docx_text(r.content)
    r = ann.export(d, "pdf")
    assert r.status_code == 200 and "root:" not in pdf_text(r.content) and squash('#read("/etc/passwd")') in squash(pdf_text(r.content)).replace("“", '"').replace("”", '"')


def test_a_large_document_is_split_or_refused_and_never_cut(ann):
    d = ann.ok("POST", f"/{(d := ann.doc())['id']}/objects", {"base_version": d["version"], "kind": "graph",
                                                            "payload": {"x_label": "t", "y_label": "v", "points": [{"x": i, "y": i} for i in range(1000)]}})
    md = ann.export(d, "markdown").text
    assert "| 0 | 0 |" in md and "| 999 | 999 |" in md and md.count("| --- | --- |") == 5
    d = ann.doc(words="\n".join(["x"] * 9000))
    assert ann.export(d, "latex", appendix=True).text.count("x") >= 9000
    for _ in range(40):
        d = ann.add(d, "\n".join("y" * 60))
    r = ann.export(d, "html")
    refused(r, 422, "limit_reached", limit="export_blocks")


def test_tools_that_are_missing_slow_or_broken(ann, api, monkeypatch, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    d = ann.new("mathematics", "secretword equals 2")

    def gone(*_):
        raise OSError("no pandoc at C:\\secretplace")
    with monkeypatch.context() as m:
        m.setattr(tools, "pandoc_info", gone)
        for fmt in ("docx", "pdf"):
            r = ann.export(d, fmt)
            refused(r, 503, "export_unavailable", reason="no_pandoc")
            assert "secretplace" not in r.text
        assert ann.export(d, "latex").status_code == 200
    with monkeypatch.context() as m:
        m.setattr(export_routes.importlib.util, "find_spec", lambda _: None)
        refused(ann.export(d, "pdf"), 503, "export_unavailable", reason="no_typst")
    before = set(Path(tempfile.gettempdir()).glob("scribe-export-*"))
    with monkeypatch.context() as m:
        m.setenv("SCRIBE_PANDOC_TIMEOUT", "0.001")
        refused(ann.export(d, "docx"), 504, "export_timeout")
    was = api.renderer
    reader = "let t='';process.stdin.on('data',d=>t+=d);process.stdin.on('end',()=>{%s});"
    try:
        for code, status, name in ((reader % "for(;;);", 504, "export_timeout"), ("process.exit(1)", 503, "export_unavailable"),
                                   (reader % "process.stdout.write(JSON.stringify({engine:'e',result:{text:1}}))", 500, "export_failed")):
            api.renderer = fake(tmp_path, code, seconds=1)
            refused(ann.export(d, "html"), status, name)
            assert not api.renderer._live
        api.renderer = Compiler(node=str(tmp_path / "none"), bundle="render")
        refused(ann.export(d, "markdown"), 503, "export_unavailable", reason="renderer_no_node")
    finally:
        api.renderer = was
    taken = [export.slots.acquire(blocking=False) for _ in range(tools.LIMITS.max_concurrent)]
    try:
        refused(ann.export(d, "html"), 503, "busy")
    finally:
        [export.slots.release() for t in taken if t]
    with monkeypatch.context() as m:
        m.setattr(export_routes, "MAX_FILE", 100)
        refused(ann.export(d, "html"), 422, "limit_reached", limit="export_bytes")
    assert set(Path(tempfile.gettempdir()).glob("scribe-export-*")) == before  # nothing is kept
    assert "secretword" not in caplog.text
    for bad in ({"format": "exe"}, {"format": "docx", "appendix": "yes"}, {"format": "docx", "x": 1}, {}):
        refused(ann.at("POST", f"/documents/{d['id']}/export", {"base_version": d["version"], **bad}, key=None), 422, "validation_error")
    ann.post(ann.get(d), "bin")
    refused(ann.export(ann.get(d), "html"), 409, "in_bin")


# --- oral defence --------------------------------------------------------------------------------------------------------------

GOOD = {
    "physics.friction-and-acceleration": "Because friction equals mu times the normal force, so a bigger mu means more friction, and friction acts against the motion, so the net force is smaller.",
    "physics.normal-force": "Only the component of the weight across the slope presses on it, and the block does not accelerate across the slope",
    "physics.mass-cancels": "Every force is proportional to the mass, so the mass cancels",
    "mathematics.check-an-integral": "I would differentiate the answer, and it must be the integrand",
    "mathematics.constant": "The derivative of a constant is zero, so any constant gives an answer",
    "mathematics.by-parts": "The derivative of u is one, e to the x is easy to integrate, and the new integral is easier",
    "computer-science.sorted": "The list must be sorted, so one can ignore the left half",
    "computer-science.ends": "Each time low moves up or high moves down, until low is greater than high",
    "music.tala": "A laghu of four and two drutams",
    "music.raga": "The raga has seven fixed notes, anything outside is foreign",
}


@pytest.mark.parametrize("subject,words", [("physics", PHYSICS), ("mathematics", CORRECT), ("computer-science", CODE_RIGHT), ("music", MUSIC)])
def test_questions_come_from_the_document_and_feedback_quotes_the_answer(ann, subject, words):
    d = ann.new(subject, words)
    s = ann.defend(d)
    assert s["experimental"] and s["subject"] == subject and s["questions"] and s["answers"] == []
    assert [q["key"] for q in s["questions"]] == [k for k in GOOD if k.startswith(subject)], s["left_out"]
    assert {q["object_id"] for q in s["questions"]} <= {o["id"] for o in d["objects"]} and [q["number"] for q in s["questions"]] == list(range(1, len(s["questions"]) + 1))
    assert not any("points" in q for q in s["questions"])  # what is expected is not shown first
    for q in s["questions"]:
        said = f"  {GOOD[q['key']]} "
        s = ann.answer(s, q["key"], said, status=201)
        a = s["answers"][-1]
        assert a["text"] == said and a["feedback"]["read"] and all(p["present"] and p["quotes"] for p in a["feedback"]["points"]), a
        assert all(x in said for p in a["feedback"]["points"] for x in p["quotes"])
        a = ann.answer(s, q["key"], "I do not know.", status=201)["answers"][-1]
        assert [(p["present"], p["quotes"], bool(p["hint"])) for p in a["feedback"]["points"]] == [(False, [], True)] * len(a["feedback"]["points"])
    words_of = json.dumps(s).lower()
    assert not any(w in words_of for w in ('"score"', '"verdict"', '"passed"', '"correct"', '"mark"', '"grade"'))
    again = ann.good("GET", f"/defence/{s['id']}")
    assert len(again["answers"]) == 2 * len(s["questions"]) and ann.get(d)["version"] == d["version"] and ann.get(d)["words"] == d["words"]  # the document is not touched
    item, = ann.good("GET", f"/documents/{d['id']}/defence")["items"]
    assert (item["id"], item["question_count"], item["answered_count"]) == (s["id"], len(s["questions"]), len(s["questions"]))
    assert ann.defend(ann.get(d))["questions"] == s["questions"]  # the same document, the same questions


def test_an_answer_the_rules_cannot_read_is_not_called_wrong(ann):
    s = ann.defend(ann.new("mathematics", CORRECT))
    for text, language in (("வகையீடு செய்ய வேண்டும்", "ta"), ("differentiate it", "ta"), ("...", "en")):
        f = ann.answer(s, "mathematics.constant", text, language)["answers"][-1]["feedback"]
        assert f["read"] is False and [(p["present"], p["quotes"], p["hint"]) for p in f["points"]] == [(None, [], None)] * 2


def test_it_refuses_rather_than_ask_something_general(ann):
    d = ann.new("humanities", WRITING)
    r = ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]})
    refused(r, 422, "defence_refused", reason="no_rules")
    assert "no rules" in r.json()["detail"] and r.json()["subjects"] == list(practice.DEFENCE_SUBJECTS)
    d = ann.new("chemistry", "Sodium")
    refused(ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}), 422, "defence_refused", reason="no_rules")
    for text in ("y equals x over 2", AMBIGUOUS, WRONG):  # nothing with a rule; an open question; a conflict, which a question would give away
        d = ann.new("mathematics", text)
        r = ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]})
        if r.status_code == 201:  # by parts was right, and what is asked is not about the wrong step
            assert [q["key"] for q in r.json()["questions"]] == ["mathematics.by-parts"] and text == WRONG
        else:
            refused(r, 422, "defence_refused", reason="no_questions")
    d = ann.new("physics", CONFLICT)
    r = ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]})
    refused(r, 422, "defence_refused", reason="no_questions")
    assert r.json()["left_out"] and all("Settle" in x["why"] for x in r.json()["left_out"])
    d = ann.doc(subject="mathematics", words=CORRECT)
    refused(ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}), 422, "defence_refused", reason="compile_first")
    d = ann.new("mathematics", CORRECT)
    last = d["objects"][-1]
    d = ann.edit(d, last["id"], title="mine now")  # changed by hand: the questions about it are left out
    refused(ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}), 422, "defence_refused", reason="compile_first")
    d = ann.post(d, "validate")["document"]
    s = ann.defend(d)
    assert [q["key"] for q in s["questions"]] == ["mathematics.by-parts"] and len(s["left_out"]) == 2
    refused(ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"] - 1}), 409, "stale_base")


def test_sessions_are_mine_idempotent_and_go_when_deleted(ann, bea, db):
    d = ann.new("mathematics", CORRECT)
    key = str(uuid4())
    one, two = (ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}, key=key) for _ in range(2))
    assert (one.status_code, two.status_code) == (201, 200) and one.json() == two.json()
    s = one.json()
    refused(ann.at("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"] + 1}, key=key), 409, "idempotency_key_reused")
    body = {"question": "mathematics.constant", "text": "\u200b \t C \r\n", "language": "en"}
    key = str(uuid4())
    one, two = (ann.at("POST", f"/defence/{s['id']}/answers", body, key=key) for _ in range(2))
    assert (one.status_code, two.status_code) == (201, 200) and len(two.json()["answers"]) == 1 and two.json()["answers"][0]["text"] == body["text"]
    for verb, path, sent in (("GET", "", None), ("DELETE", "", None), ("POST", "/answers", body)):
        for who, sid in ((bea, s["id"]), (ann, NOWHERE), (ann, "x"), (ann, s["id"].upper())):
            refused(who.at(verb, f"/defence/{sid}{path}", sent), 404, "not_found")
    for bad in ({"question": "mathematics.constant", "text": "", "language": "en"}, {"question": "mathematics.constant", "text": "x" * 5001, "language": "en"},
                {"question": "mathematics.constant", "text": "x", "language": "fr"}, {"question": "mathematics.constant", "text": "x"}, {**body, "score": 1}, {**body, "text": "\x00"}):
        refused(ann.at("POST", f"/defence/{s['id']}/answers", bad), 422, "validation_error")
    refused(ann.at("POST", f"/defence/{s['id']}/answers", {**body, "question": "physics.normal-force"}), 404, "not_found")
    refused(ann.at("POST", f"/defence/{s['id']}/answers", body, key=None), 422, "validation_error")
    assert ann.good("DELETE", f"/defence/{s['id']}") == {"deleted": s["id"]}
    assert db.admin(f"select (select count(*) from scribe.defence_sessions where user_id = '{ann.id}') + (select count(*) from scribe.defence_answers where user_id = '{ann.id}')") == [(0,)]
    refused(ann.at("POST", f"/defence/{s['id']}/answers", body, key=key), 404, "not_found")
    s = ann.defend(d)
    ann.post(d, "bin")
    ann.ok("DELETE", f"/{d['id']}?base_version={d['version'] + 1}")  # a document takes its sessions along
    refused(ann.at("GET", f"/defence/{s['id']}"), 404, "not_found")


BAD = [{}, {"read": True, "points": []}, {"read": True, "points": [{"id": "p1", "name": "the derivative of a constant is zero", "present": True, "quotes": ["not said"], "hint": None}]},
       {"read": True, "points": [], "score": 5}]


def test_feedback_that_is_not_what_it_should_be_is_no_feedback(ann, api, monkeypatch, db):
    s = ann.defend(ann.new("mathematics", CORRECT))
    q = {"points": [{"id": "p1", "name": "the derivative of a constant is zero"}]}
    for raw in (*BAD, None, {"read": True, "points": [{**BAD[2]["points"][0], "quotes": []}]}, {"read": False, "points": [{**BAD[2]["points"][0], "quotes": []}]}):
        with monkeypatch.context() as m:
            m.setattr(api.compiler, "run", lambda *_, raw=raw: raw)
            with pytest.raises(ApiError) as e:
                practice.feedback(api.compiler, {"key": "x", **q}, "an answer", "en")
            assert e.value.code == "compiler_unavailable"
            refused(ann.at("POST", f"/defence/{s['id']}/answers", {"question": "mathematics.constant", "text": "secretanswer", "language": "en"}), 503, "compiler_unavailable")
    assert db.admin(f"select count(*) from scribe.defence_answers where user_id = '{ann.id}'") == [(0,)]


def test_long_and_odd_answers_end_in_feedback(ann):
    s = ann.defend(ann.new("physics", PHYSICS))
    for q in s["questions"]:
        for text in ("friction mu more " * 290, ", " * 2500, "a" * 5000, "because and so which " * 230, "<script>alert(1)</script> ${x}", "friction " + "up the slope " * 300):
            a = ann.answer(s, q["key"], text[:5000])["answers"][-1]
            assert a["text"] == text[:5000]


# --- the knowledge graph -----------------------------------------------------------------------------------------------------------

def test_it_is_off_until_a_yes_to_this_notice_and_off_again_at_once(ann, db):
    assert ann.good("GET", "/me/knowledge/consent")["granted"] is False and ann.graph()["nodes"] == []
    d = ann.new("mathematics", CORRECT)
    s = ann.defend(d)
    ann.answer(s, "mathematics.constant", GOOD["mathematics.constant"])
    assert db.admin(f"select (select count(*) from scribe.graph_nodes where user_id = '{ann.id}') + (select count(*) from scribe.graph_evidence where user_id = '{ann.id}')") == [(0,)]
    for path, body in (("nodes", {"label": "x"}), ("evidence", {"label": "x", "document_id": d["id"]})):
        refused(ann.at("POST", f"/me/knowledge/{path}", body), 409, "consent_needed", notice_version=practice.NOTICE["version"])
    for bad, status, code in (({"granted": True}, 409, "stale_notice"), ({"granted": True, "notice_version": "old"}, 409, "stale_notice"), ({"granted": "yes"}, 422, "validation_error"),
                              ({"granted": True, "notice_version": practice.NOTICE["version"], "delete": True}, 422, "validation_error"), ({"granted": False}, 422, "validation_error"), ({}, 422, "validation_error")):
        refused(ann.at("POST", "/me/knowledge/consent", bad, key=None), status, code)
    c = ann.agree()
    assert c["granted"] and c["notice_version"] == practice.NOTICE["version"] and c["at"].endswith("+00:00") and c["deleted"] is None
    n = ann.node("Integration")
    ann.keep(d, node_id=n["id"])
    off = ann.good("POST", "/me/knowledge/consent", {"granted": False, "delete": False}, key=None)
    assert off["granted"] is False and off["deleted"] is None and len(ann.graph()["nodes"]) == 1  # still theirs to see, export and delete
    for verb, path, body in (("POST", "nodes", {"label": "y"}), ("POST", "evidence", {"node_id": n["id"], "document_id": d["id"]}),
                             ("PATCH", f"nodes/{n['id']}", {"base_version": 1, "label": "z"})):
        refused(ann.at(verb, f"/me/knowledge/{path}", body), 409, "consent_needed")
    assert ann.good("GET", "/me/knowledge/export")["nodes"][0]["label"] == "Integration"
    ann.agree()
    off = ann.good("POST", "/me/knowledge/consent", {"granted": False, "delete": True}, key=None)
    assert off["deleted"] == {"nodes": 1, "edges": 0, "evidence": 1} and ann.graph()["nodes"] == []
    said = db.admin(f"select number, granted, notice from scribe.consents where user_id = '{ann.id}' order by number")
    assert said == [(i + 1, g, practice.NOTICE["version"]) for i, g in enumerate((True, False, True, False))]
    assert ann.good("GET", "/me/preferences", key=None)["knowledge_graph_visible"] is True  # a way of showing things, and no consent


def test_states_come_from_what_was_kept_and_nothing_else(ann):
    ann.agree()
    d = ann.new("mathematics", CORRECT)
    n = ann.node("Integration", subject="mathematics")
    assert n["state"] is None and n["counts"] == {"encountered": 0, "explained": 0, "demonstrated": 0}

    def state(**kw):
        ann.keep(d, node_id=n["id"], **kw)
        return ann.graph()["nodes"][0]["state"]
    assert state() == "encountered" and state(object_id=d["objects"][0]["id"]) == "encountered"  # the problem: unchecked
    assert state(object_id=d["objects"][-1]["id"]) == "encountered"  # Verified, but nothing from anywhere else
    e = ann.graph()["nodes"][0]["evidence"]
    assert [x["kind"] for x in e] == ["encountered", "encountered", "demonstrated"] and e[2]["verdict"] == "verified" and all(x["document_id"] == d["id"] and x["kept_at"] for x in e)
    s = ann.defend(d)
    s = ann.answer(s, "mathematics.constant", "I do not know")
    dunno = {"session_id": s["id"], "answer_id": s["answers"][-1]["id"]}
    for x in e:
        ann.good("DELETE", f"/me/knowledge/evidence/{x['id']}")
    assert ann.graph()["nodes"][0]["state"] is None
    assert state(**dunno) == "encountered"
    s = ann.answer(s, "mathematics.constant", GOOD["mathematics.constant"])
    assert state(session_id=s["id"], answer_id=s["answers"][-1]["id"]) == "explained"
    assert ann.graph()["nodes"][0]["evidence"][-1]["words"] == GOOD["mathematics.constant"]
    assert state(object_id=d["objects"][-1]["id"]) == "demonstrated"
    assert "mastery" in ann.graph()["meaning"]["demonstrated"] and "not mastery" in ann.graph()["meaning"]["demonstrated"]
    by_hand = ann.add(d, "x")
    ann.good("DELETE", f"/defence/{s['id']}")  # the source takes its evidence along
    assert [x["kind"] for x in ann.graph()["nodes"][0]["evidence"]] == ["demonstrated"] and ann.graph()["nodes"][0]["state"] == "encountered"
    assert by_hand


def test_editing_merging_connecting_and_deleting(ann):
    ann.agree()
    d = ann.new("mathematics", CORRECT)
    a, b, c = (ann.node(x) for x in ("Rate", "rate of change", "Velocity"))
    refused(ann.at("POST", "/me/knowledge/nodes", {"label": " RATE "}), 422, "limit_reached", limit="graph_labels")
    out = ann.good("PATCH", f"/me/knowledge/nodes/{a['id']}", {"base_version": 1, "label": "Rate of x", "note": "  mine\n", "subject": "physics"})
    a = out["nodes"][0]
    assert (a["label"], a["note"], a["subject"], a["version"]) == ("Rate of x", "  mine\n", "physics", 2)
    refused(ann.at("PATCH", f"/me/knowledge/nodes/{a['id']}", {"base_version": 1, "label": "q"}), 409, "stale_base", head_version=2)
    edge = {"from_node": a["id"], "to_node": c["id"], "kind": "related", "note": "v = ds/dt", "document_id": d["id"], "object_id": d["objects"][0]["id"]}
    key = str(uuid4())
    one, two = (ann.at("POST", "/me/knowledge/edges", edge, key=key) for _ in range(2))
    assert (one.status_code, two.status_code) == (201, 200) and len(two.json()["edges"]) == 1 and two.json()["edges"][0]["document_id"] == d["id"]
    refused(ann.at("POST", "/me/knowledge/edges", edge), 422, "limit_reached", limit="graph_same_edge")
    ann.good("POST", "/me/knowledge/edges", {"from_node": b["id"], "to_node": c["id"], "kind": "related"})
    ann.good("POST", "/me/knowledge/edges", {"from_node": a["id"], "to_node": b["id"], "kind": "same_as"})
    ann.keep(d, node_id=b["id"])
    refused(ann.at("POST", f"/me/knowledge/nodes/{a['id']}/merge", {"base_version": 2, "other": b["id"], "other_version": 9}), 409, "stale_base")
    assert len(ann.graph()["nodes"]) == 3
    out = ann.good("POST", f"/me/knowledge/nodes/{a['id']}/merge", {"base_version": 2, "other": b["id"], "other_version": 1}, key=None)
    assert [n["label"] for n in out["nodes"]] == ["Rate of x", "Velocity"] and out["nodes"][0]["state"] == "encountered" and out["nodes"][0]["version"] == 3
    assert [(e["from"], e["to"], e["kind"], e["note"]) for e in out["edges"]] == [(a["id"], c["id"], "related", "v = ds/dt")]
    out = ann.good("POST", "/me/knowledge/evidence", {"label": "VELOCITY", "document_id": d["id"]})
    assert len(out["nodes"]) == 2 and out["nodes"][1]["state"] == "encountered"  # a name that is there is that concept
    out = ann.good("POST", "/me/knowledge/evidence", {"label": "Constant", "subject": "mathematics", "document_id": d["id"]})
    assert [n["label"] for n in out["nodes"]] == ["Rate of x", "Velocity", "Constant"]
    refused(ann.at("DELETE", f"/me/knowledge/nodes/{c['id']}?base_version=7"), 409, "stale_base", head_version=1)
    ann.good("DELETE", f"/me/knowledge/nodes/{c['id']}?base_version=1")
    assert ann.graph()["edges"] == []
    whole = ann.at("GET", "/me/knowledge/export")
    assert whole.headers["content-disposition"] == 'attachment; filename="scribe-knowledge-graph.json"' and [n["label"] for n in whole.json()["nodes"]] == ["Rate of x", "Constant"]
    ann.post(ann.get(d), "bin")
    ann.ok("DELETE", f"/{d['id']}?base_version={ann.get(d)['version']}")
    assert all(n["evidence"] == [] and n["state"] is None for n in ann.graph()["nodes"])  # what came from the document went with it
    assert ann.good("DELETE", "/me/knowledge")["deleted"] == {"nodes": 2, "edges": 0, "evidence": 0}


def test_what_is_anothers_or_nobodys_is_the_same_404_and_strict_bodies(ann, bea):
    for p in (ann, bea):
        p.agree()
    d, e = ann.new("mathematics", CORRECT), bea.new("mathematics", CORRECT)
    n, m, other = ann.node("x"), bea.node("x"), ann.node("other")
    s = bea.defend(e)
    s = bea.answer(s, "mathematics.constant", "zero")
    theirs = {"session_id": s["id"], "answer_id": s["answers"][0]["id"]}
    want = ann.at("GET", f"/documents/{NOWHERE}").json()
    for verb, path, body in (
            ("PATCH", "nodes/{n}", {"base_version": 1, "label": "q"}), ("DELETE", "nodes/{n}?base_version=1", None), ("POST", "nodes/{n}/merge", {"base_version": 1, "other": n["id"], "other_version": 1}),
            ("POST", "edges", {"from_node": n["id"], "to_node": "{n}", "kind": "related"}), ("POST", "evidence", {"node_id": "{n}", "document_id": d["id"]}),
            ("POST", "evidence", {"node_id": n["id"], "document_id": "{d}"}), ("POST", "evidence", {"label": "x", "document_id": d["id"], "object_id": "{o}"}),
            ("POST", "edges", {"from_node": n["id"], "to_node": other["id"], "kind": "related", "document_id": "{d}"}),
            ("DELETE", "edges/{n}", None), ("DELETE", "evidence/{n}", None), ("POST", "evidence", {"label": "x", "document_id": d["id"], **theirs}), ("POST", "evidence", {"label": "x", "document_id": e["id"], **theirs})):
        for ids in ({"n": m["id"], "d": e["id"], "o": e["objects"][0]["id"]}, {"n": NOWHERE, "d": NOWHERE, "o": NOWHERE}):
            sent = body and {k: v.format(**ids) if isinstance(v, str) and v.startswith("{") else v for k, v in body.items()}
            r = ann.at(verb, f"/me/knowledge/{path.format(**ids)}", sent)
            assert (r.status_code, r.json()) == (404, want), (path, sent, r.text)
    for path, bad in (("nodes", {"label": ""}), ("nodes", {"label": "x" * 121}), ("nodes", {"label": "a\nb"}), ("nodes", {"label": "y", "state": "demonstrated"}), ("nodes", {"label": "y", "subject": "magic"}),
                      ("evidence", {"document_id": d["id"]}), ("evidence", {"label": "y", "node_id": n["id"], "document_id": d["id"]}), ("evidence", {"label": "y"}),
                      ("evidence", {"label": "y", "document_id": d["id"], "kind": "demonstrated"}), ("evidence", {"label": "y", "document_id": d["id"], "session_id": NOWHERE}),
                      ("evidence", {"label": "y", "document_id": d["id"], "object_id": NOWHERE, "session_id": NOWHERE, "answer_id": NOWHERE}),
                      ("edges", {"from_node": n["id"], "to_node": n["id"], "kind": "related"}), ("edges", {"from_node": n["id"], "to_node": NOWHERE, "kind": "causes"}),
                      ("edges", {"from_node": n["id"], "to_node": NOWHERE, "kind": "related", "object_id": NOWHERE})):
        refused(ann.at("POST", f"/me/knowledge/{path}", bad), 422, "validation_error")
    assert [x["evidence"] for x in ann.graph()["nodes"]] == [[], []] and bea.graph()["nodes"][0]["evidence"] == []


def test_a_no_and_a_keep_at_once_leave_nothing_behind_the_no(ann, db):
    ann.agree()
    d = ann.doc()
    go = threading.Barrier(5)
    done: list[int] = []

    def put(i):
        p = Person()
        p.id = ann.id
        go.wait()
        for j in range(4):
            done.append(p.at("POST", "/me/knowledge/evidence", {"label": f"c{i}-{j}", "document_id": d["id"]}).status_code)
    threads = [threading.Thread(target=put, args=(i,)) for i in range(4)]
    [t.start() for t in threads]
    go.wait()
    ann.good("POST", "/me/knowledge/consent", {"granted": False, "delete": True}, key=None)
    [t.join() for t in threads]
    assert set(done) <= {201, 409} and 409 in done and ann.graph()["nodes"] == []


def test_the_limits_of_the_graph_are_held_by_the_database(ann, db):
    ann.agree()
    db.admin(f"insert into scribe.graph_nodes (user_id, label) select '{ann.id}', 'n' || i from generate_series(1, 500) i")
    refused(ann.at("POST", "/me/knowledge/nodes", {"label": "one more"}), 422, "limit_reached", limit="graph_nodes", max=500)
    db.admin(*(f"insert into scribe.consents (user_id, what, number, granted, notice) values ('{ann.id}', 'knowledge_graph', 1, {g}, 'x')" for g in ("true", "false") * 100))
    refused(ann.at("POST", "/me/knowledge/consent", {"granted": True, "notice_version": practice.NOTICE["version"]}, key=None), 422, "limit_reached", limit="consents")
    assert ann.good("POST", "/me/knowledge/consent", {"granted": False, "delete": True}, key=None)["granted"] is False


def test_nothing_of_it_while_a_sitting_is_open_but_leaving(ann, kit):
    ann.agree()
    d = ann.new("mathematics", CORRECT)
    s, n = ann.defend(d), ann.node("x")
    kit.live()
    try:
        for verb, path, body in (("POST", f"/documents/{d['id']}/defence", {"base_version": d["version"]}), ("GET", f"/documents/{d['id']}/defence", None), ("GET", f"/defence/{s['id']}", None),
                                 ("POST", f"/defence/{s['id']}/answers", {"question": "mathematics.constant", "text": "x", "language": "en"}), ("GET", "/me/knowledge", None),
                                 ("POST", "/me/knowledge/nodes", {"label": "y"}), ("PATCH", f"/me/knowledge/nodes/{n['id']}", {"base_version": 1, "label": "z"}),
                                 ("POST", f"/me/knowledge/nodes/{n['id']}/merge", {"base_version": 1, "other": NOWHERE, "other_version": 1}), ("POST", "/me/knowledge/edges", {}),
                                 ("POST", "/me/knowledge/evidence", {}), ("POST", "/me/knowledge/consent", {"granted": True, "notice_version": practice.NOTICE["version"]})):
            refused(ann.at(verb, path, body), 403, "policy_forbidden")
        ann.good("GET", "/me/knowledge/export")
        ann.good("DELETE", f"/defence/{s['id']}")
        assert ann.good("POST", "/me/knowledge/consent", {"granted": False, "delete": True}, key=None)["deleted"]["nodes"] == 1
        ann.good("DELETE", "/me/knowledge")
    finally:
        kit.clock.forward(10 * 3600_000)


# --- rate limits ------------------------------------------------------------------------------------------------------------------

class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


def test_a_bucket_fills_again_with_time_and_a_refusal_costs_nothing():
    c = Clock()
    lim = Limiter({"export": Rule(3, 60, 5)}, c)
    assert [lim.take("export", "a", "1.1.1.1") for _ in range(4)] == [0, 0, 0, 20]
    assert lim.take("export", "a", "1.1.1.1") == 20
    c.now += 19.5
    assert lim.take("export", "a", "1.1.1.1") == 1
    c.now += 0.5
    assert lim.take("export", "a", "1.1.1.1") == 0 and lim.take("export", "a", "2.2.2.2") == 20  # another address does not help
    assert lim.take("export", "b", "1.1.1.1") == 0 and lim.take("export", "c", "1.1.1.1") == 0  # the address still has calls: 5, and one came back
    assert lim.take("export", "d", "1.1.1.1") == 4  # and now not, whoever asks: it gets one back every 12 seconds
    c.now += 1e6
    assert [lim.take("export", "a", "1.1.1.1") for _ in range(4)] == [0, 0, 0, 20]  # never more than full
    c.now -= 500
    assert lim.take("export", "a", "9.9.9.9") == 20  # a clock that goes back gives nothing


def test_addresses_and_memory():
    assert limits.address("2001:db8::1") == limits.address("2001:db8::ffff") != limits.address("2001:db8:0:1::1")
    assert limits.address("::ffff:1.2.3.4") == limits.address("1.2.3.4") == "1.2.3.4" and limits.address(None) == "unknown" and limits.address("fe80::1%eth0") == "fe80::"
    lim = Limiter({"edit": Rule(1, 60, 1)}, Clock(), most=100)
    assert lim.take("edit", "victim", "0.0.0.0") == 0
    for i in range(1000):
        lim.take("edit", None, f"10.0.{i // 250}.{i % 250}")
    assert len(lim._addresses) == 100 and lim.take("edit", "victim", "7.7.7.7") == 60  # many addresses push out no user


def test_every_writing_route_has_a_kind_and_reading_is_free():
    every = [r for x in (routes, document_routes, compile_routes, export_routes, practice_routes, account_routes, exam_routes) for r in x.router.routes] + exam_routes.sitting.routes
    assert {(m, r.path) for r in every for m in r.methods} == {(m.upper(), p) for p, ms in app.openapi()["paths"].items() for m in ms if p.startswith("/api/v1")}
    for r in every:
        for m in r.methods:
            kind = limits.kind_of(m, r.path)
            assert (kind in limits.RULES) if m != "GET" and (m, r.path) not in limits.FREE else (kind is None or kind == "data"), (m, r.path)
            if kind:
                assert [d.call for d in r.dependant.dependencies if d.call in (routes.rate, routes.rate_of_sign_in)] == [routes.rate_of_sign_in if kind == "sign_in" else routes.rate], r.path
    for (m, p) in (*limits.KINDS, *limits.FREE):
        assert any(r.path == p and m in r.methods for r in every), p
    assert Api.from_env().limiter is not None  # what the service uses


def test_too_many_calls_are_a_429_that_says_when(ann, bea, api):
    c = Clock()
    api.limiter = Limiter({**{k: Rule(2, 60, 6) for k in limits.RULES}}, c)
    try:
        d = ann.doc()
        d = ann.say(d, "x equals 1")
        out = ann.compile(d)["document"]
        calls = {"edit": lambda: ann("PATCH", f"/{d['id']}", {"base_version": 99, "favourite": True}), "words": lambda: ann("POST", f"/{d['id']}/words", {"base_version": 99, "text": "x", "language": "en"}),
                 "compile": lambda: ann("POST", f"/{d['id']}/validate", {"base_version": out["version"]}), "export": lambda: ann.export(out, "markdown"),
                 "ai": lambda: ann.at("POST", f"/documents/{d['id']}/objects/{NOWHERE}/ai", {"base_version": 1, "send_to_ai": True}),
                 "practice": lambda: ann.at("POST", "/me/knowledge/nodes", {"label": "x"}), "data": lambda: ann.at("GET", "/me/knowledge/export")}
        for kind, call in calls.items():
            got = [call() for _ in range(3)]
            while got[-1].status_code != 429:
                got.append(call())
            assert len(got) <= 3
            refused(got[-1], 429, "rate_limited", kind=kind)
            assert got[-1].headers["retry-after"] == str(got[-1].json()["retry_after"]) == "30" and "x equals" not in got[-1].text
        assert len(ann.get(d)["words"]) == 1 and bea("GET").status_code == 200  # reading is not counted, and nothing was stored
        assert bea.doc() and bea.doc()
        refused(bea("POST", "", {"title": "x", "subject": "physics"}), 429, "rate_limited")
        r = ann.c.post("/api/v1/documents", json={}, headers={"Origin": "http://localhost:3000", "Idempotency-Key": "k", **bearer(ann.id)})
        assert r.status_code == 429 and "Retry-After" in r.headers["access-control-expose-headers"]
        c.now += 30
        assert bea.doc()
        assert ann.c.post("/api/v1/documents", json={}).status_code == 401  # who is asking comes first
    finally:
        api.limiter = None


def test_the_development_sign_in_is_limited_by_address():
    was = app.state.api_v1
    dev = app.state.api_v1 = Api(Settings(database_url="postgresql://scribe_app:x@127.0.0.1:1/x", dev_auth=True, production=False), limiter=Limiter(clock=Clock()))
    try:
        c = Person().c
        got = [c.post("/api/v1/auth/dev/sign-in", json={"email": f"a{i}@example.org"}).status_code for i in range(21)]
        assert got == [200] * 20 + [429]
    finally:
        dev.close()
        app.state.api_v1 = was


# --- all of one's data, and leaving -----------------------------------------------------------------------------------------------

def unpack(r) -> dict:
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip" and r.headers["cache-control"] == "no-store"
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        return {n: json.loads(z.read(n)) for n in z.namelist()}


def full(p) -> dict:
    p.agree()
    d = p.new("mathematics", CORRECT)
    s = p.defend(d)
    s = p.answer(s, "mathematics.constant", "my very own answer")
    p.keep(d, label="Constant", session_id=s["id"], answer_id=s["answers"][0]["id"])
    n = p.node("Other")
    p.good("POST", "/me/knowledge/edges", {"from_node": n["id"], "to_node": p.graph()["nodes"][0]["id"], "kind": "related"})
    return d


def test_every_table_is_in_the_data_a_user_gets(ann, bea, db):
    d, _ = full(ann), full(bea)
    got = unpack(ann.at("GET", "/me/data"))
    assert set(got) == {"account.json", "about.json", f"documents/{d['id']}.json"} and got["about.json"]["complete"] and got["about.json"]["next"] is None
    one = got[f"documents/{d['id']}.json"]
    assert set(account_routes.OF_ACCOUNT) | set(account_routes.OF_DOCUMENT) | {"users", "documents", "defence_answers"} | set(account_routes.OF_EXAM) | {"exams", "examiners", "exam_locks"} == {t.name for t in Base.metadata.tables.values()}
    assert one["document_words"][0]["text"] == CORRECT and one["defence_answers"][0]["text"] == "my very own answer" and len(one["objects"]) == 4 and one["versions"] and one["compilations"]
    a = got["account.json"]
    assert a["user"]["id"] == ann.id and a["consents"][0]["granted"] and len(a["graph_nodes"]) == 2 and a["graph_edges"] and a["graph_evidence"][0]["words"] == "my very own answer" and a["user_preferences"]
    assert bea.id not in json.dumps(got) and db.admin(f"select count(*) from scribe.documents where user_id = '{ann.id}'") == [(1,)]
    refused(ann.at("GET", "/me/data?after=x"), 404, "not_found")
    refused(ann.at("GET", "/me/data?x=1"), 422, "validation_error")


def test_a_lot_of_data_comes_in_parts(ann, monkeypatch):
    ids = {ann.doc(words="x" * 500)["id"] for _ in range(5)}
    monkeypatch.setattr(account_routes, "PART", 3000)
    seen, after, parts = set(), "", 0
    while True:
        got = unpack(ann.at("GET", "/me/data" + after))
        assert ("account.json" in got) is (parts == 0)
        names = {n[10:-5] for n in got if n.startswith("documents/")}
        assert names and not names & seen
        seen |= names
        parts += 1
        if got["about.json"]["complete"]:
            break
        after = f"?after={got['about.json']['next']}"
    assert seen == ids and parts > 1
    monkeypatch.setattr(account_routes, "_one", threading.BoundedSemaphore(1))
    account_routes._one.acquire()
    monkeypatch.setattr(account_routes._one, "acquire", lambda timeout: False)
    refused(ann.at("GET", "/me/data"), 503, "busy")


BYE = {"base_version": 1, "confirm": "erase my account", "data_exported": True}


def test_closing_erases_everything_but_the_id_and_the_times(ann, bea, db):
    full(ann), full(bea)
    for bad in ({}, {**BYE, "confirm": "yes"}, {**BYE, "data_exported": False}, {**BYE, "user": bea.id}, {**BYE, "base_version": "1"}):
        refused(ann.at("POST", "/me/close", bad, key=None), 422, "validation_error")
    refused(ann.at("POST", "/me/close", {**BYE, "base_version": 7}, key=None), 409, "stale_base", head_version=1)
    refused(Person().at("POST", "/me/close", BYE, key=None), 404, "not_found")  # nobody yet, and not made by this
    theirs, mine = rows_of(db, bea), rows_of(db, ann)
    assert mine > 15
    r = ann.at("POST", "/me/close", BYE, key=None)
    assert r.status_code == 200 and r.json()["closed"] and "id of your account" in r.json()["kept"][0] and "sign-in service" in r.json()["sign_in"]
    assert rows_of(db, ann) == 1 and rows_of(db, bea) == theirs
    assert db.admin(f"select display_name, deleted_at is not null from scribe.users where id = '{ann.id}'") == [(None, True)]
    for verb, path, body in (("GET", "/me", None), ("GET", "/documents", None), ("POST", "/documents", {"title": "x", "subject": "physics"}), ("GET", "/me/data", None), ("GET", "/me/knowledge", None),
                             ("POST", "/me/knowledge/consent", {"granted": True, "notice_version": practice.NOTICE["version"]}), ("GET", "/me/preferences", None)):
        refused(ann.at(verb, path, body), 403, "account_closed")  # the token is still good, and opens nothing
    assert ann.at("POST", "/me/close", BYE, key=None).status_code == 200 and rows_of(db, ann) == 1  # again: nothing more
    refused(ann.at("GET", "/me"), 403, "account_closed")


def test_the_shared_demo_account_cannot_be_closed(ann, bea, db, monkeypatch):
    monkeypatch.setenv("SCRIBE_PROTECTED_ACCOUNTS", f" {str(ann.id).upper()} , not-an-id")
    ann.doc()
    refused(ann.at("POST", "/me/close", BYE, key=None), 403, "policy_forbidden", reason="demo_account")
    assert rows_of(db, ann) > 1 and ann.at("GET", "/documents", key=None).status_code == 200  # nothing was erased
    bea.doc()
    assert bea.at("POST", "/me/close", BYE, key=None).status_code == 200  # everyone else still can


def test_writing_while_it_closes_leaves_nothing(ann, db):
    d = full(ann)
    go, codes = threading.Barrier(5), []

    def write(i):
        p = Person()
        p.id = ann.id
        go.wait()
        for j in range(6):
            r = [lambda: p("POST", "", {"title": "t", "subject": "physics", "words": "w"}), lambda: p("POST", f"/{d['id']}/words", {"base_version": 1, "text": "x", "language": "en"}),
                 lambda: p.at("POST", "/me/knowledge/nodes", {"label": f"{i}-{j}"}), lambda: p.at("PATCH", "/me/preferences", {"base_version": 1, "density": "compact"})][i]()
            codes.append(r.status_code)
    threads = [threading.Thread(target=write, args=(i,)) for i in range(4)]
    [t.start() for t in threads]
    go.wait()
    assert ann.at("POST", "/me/close", BYE, key=None).status_code == 200
    [t.join() for t in threads]
    assert 500 not in codes and 403 in codes, codes
    assert rows_of(db, ann) == 1


@pytest.mark.parametrize("role,write", [
    ("without the trigger", "insert into scribe.documents (user_id, title, subject) values ('{u}', 't', 'physics')"),
    ("app", "insert into scribe.consents (user_id, what, granted, notice) values ('{u}', 'knowledge_graph', true, 'x')"),
    ("app", "insert into scribe.documents (user_id, title, subject) values ('{u}', 't', 'physics')"),
    ("app", "insert into scribe.graph_nodes (user_id, label) values ('{u}', 'n')"),
    ("app", "insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) values ('{u}', 'k', 'h', '{u}')"),
    ("compiler", "insert into scribe.idempotency_keys (user_id, key, request_hash, document_id) values ('{u}', 'k', 'h', '{u}')"),
    ("app", "insert into scribe.document_words (user_id, document_id, text) select '{u}', id, 'x' from scribe.documents"),
])
def test_a_write_that_waits_for_the_closing_is_refused(ann, db, role, write):
    """The moment itself: the write begins while the account is open, waits, and goes on when it is closed."""
    ann.agree()
    ann.doc()
    me = f"select set_config('scribe.user_id', '{ann.id}', true)"
    got: list[str] = []
    bites = role == "without the trigger"
    if bites:
        db.admin("alter table scribe.documents disable trigger z_still_open")
    with psycopg.connect(db.eraser_url) as eraser, psycopg.connect(db.compiler_url if role == "compiler" else db.app_url) as other:
        eraser.execute(me)
        eraser.execute("select 1 from scribe.users where id = %s for update", (ann.id,))
        eraser.execute("update scribe.users set deleted_at = now(), display_name = null where id = %s", (ann.id,))
        for t in account_routes.ERASED:
            eraser.execute(f"delete from scribe.{t} where user_id = %s", (ann.id,))
        other.execute(me)

        def go():
            try:
                other.execute(write.format(u=ann.id))
                other.commit()
                got.append("written")
            except psycopg.Error as e:
                other.rollback()
                got.append(e.sqlstate or "none")
        t = threading.Thread(target=go)
        t.start()
        while not db.admin(f"select 1 from pg_stat_activity where pid = {other.info.backend_pid} and wait_event_type = 'Lock'"):
            assert t.is_alive(), got  # it must really have waited
        eraser.commit()
        t.join(20)
    if bites:
        db.admin("alter table scribe.documents enable trigger z_still_open")
        assert got == ["written"] and rows_of(db, ann) == 2  # so it is the trigger that holds
    else:
        assert got in (["42501"], ["23503"]) and rows_of(db, ann) == 1, got


def test_without_the_eraser_nothing_is_closed(ann, api, db):
    ann.doc()
    was, api._eraser_db = api._eraser_db, None
    try:
        refused(ann.at("POST", "/me/close", BYE, key=None), 503, "erasing_unavailable", reason="not_configured")
        assert ann("GET").status_code == 200
    finally:
        api._eraser_db = was
    good = {"SCRIBE_DATABASE_URL": "postgresql://scribe_app:x@127.0.0.1/s", "SCRIBE_ERASER_DATABASE_URL": "postgresql://scribe_eraser:hunter2@127.0.0.1/s"}
    assert Settings.load(good, None).eraser_url and "hunter2" not in repr(Settings.load(good, None))
    for name in ("SCRIBE_DATABASE_URL", "SCRIBE_MIGRATION_DATABASE_URL", "SCRIBE_COMPILER_DATABASE_URL"):
        with pytest.raises(SettingsError, match="SCRIBE_ERASER_DATABASE_URL") as e:
            Settings.load({**good, name: "postgresql://scribe_eraser:y@127.0.0.1/s"}, None)
        assert "hunter2" not in str(e.value)


def test_nothing_a_student_writes_is_logged(ann, caplog):
    caplog.set_level(logging.DEBUG)
    ann.agree()
    d = ann.new("mathematics", CORRECT)
    s = ann.answer(ann.defend(d), "mathematics.constant", "topsecretanswer zero")
    ann.keep(d, label="topsecretlabel", session_id=s["id"], answer_id=s["answers"][0]["id"])
    for fmt in ("markdown", "docx"):
        assert ann.export(d, fmt, appendix=True).status_code == 200
    ann.at("GET", "/me/data")
    ann.at("POST", "/me/knowledge/nodes", {"label": "topsecretlabel", "x": 1})
    assert "topsecret" not in caplog.text and CORRECT[:30] not in caplog.text


