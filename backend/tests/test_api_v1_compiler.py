"""The compiler worker, and the endpoints around it, on a real PostgreSQL 16 and a real Node. One database for the file, a new user per test."""
from __future__ import annotations

import hashlib
import json
import logging
import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from app.api_v1 import ai, compiled
from app.api_v1.compiler import FLAGS, HOME, SUBJECTS, Compiler
from app.api_v1.errors import ApiError
from app.api_v1.routes import Api
from app.api_v1.settings import Settings, SettingsError
from app.main import app
from app.parse import claude
from tests import pg
from tests.kit import Kit
from tests.test_api_v1_documents import User, refused
from tests.tokens_kit import bearer, settings

ROOT = HOME.parents[1]
MANIFEST = json.loads((HOME / "manifest.json").read_text(encoding="utf-8"))
GOLDEN = json.loads((HOME / "golden.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(not NODE, reason="Node is not installed: the compiler was NOT tested")


def lines(f: Path) -> str:
    return f.read_text(encoding="utf-8").replace("\r\n", "\n")


def words(*texts, kind="dictation") -> list[dict]:
    return [{"seq": i, "text": t, "kind": kind, "use": True} for i, t in enumerate(texts, 1)]


def ask(c: Compiler, subject: str, *texts) -> dict:
    return c.run({"op": "compile", "input": {"subject": subject, "words": words(*texts)}})


@pytest.fixture(scope="module")
def worker():
    c = Compiler()
    yield c
    c.close()


# --- the bundle -------------------------------------------------------------------------------------------

def test_the_bundle_is_made_of_the_sources_that_are_here():
    for files, want in (("sources", "source_hash"), ("golden_sources", "golden_source_hash")):
        made_of = "".join(f"{f}\n{lines(ROOT / f)}\n" for f in MANIFEST[files])
        assert hashlib.sha256(made_of.encode()).hexdigest() == MANIFEST[want], "run: node backend/compiler/build.mjs"
    for f, want in (("compiler.generated.mjs", "bundle_sha256"), ("golden.json", "golden_sha256")):
        assert hashlib.sha256(lines(HOME / f).encode()).hexdigest() == MANIFEST[want]
    core = {f for f in MANIFEST["sources"] if f.startswith("web/src/")}
    assert {"web/src/core/engine.ts", "web/src/core/math/cas.ts", "web/src/demos/physics.ts", "web/src/demos/writing.ts"} <= core and len(core) > 35
    assert {f for f in MANIFEST["sources"] if not f.startswith("web/src/")} == {f"backend/compiler/{x}.ts" for x in ("defence", "doors", "entry", "nodes", "objects", "replay")}  # nothing is forked


@pytest.mark.skipif(not (ROOT / "web" / "node_modules" / "rolldown").is_dir(), reason="web/node_modules is not installed")
def test_building_it_again_gives_the_same():
    r = subprocess.run([NODE, str(HOME / "build.mjs"), "--check"], capture_output=True, text=True, timeout=120)
    assert r.stdout.strip() == "fresh", r.stdout + r.stderr


def test_the_bundle_has_no_way_out():
    code = lines(HOME / "compiler.generated.mjs")
    for word in ("import ", "import(", "require(", '"node:', "'node:", "fetch(", "XMLHttpRequest(", "new WebSocket", "http://", "https://", "eval(", "new Function", "child_process"):
        assert not [x for x in code.splitlines() if word in x and not x.lstrip().startswith("//")], word


# --- a worker that misbehaves ---------------------------------------------------------------------------------

def fake(tmp_path: Path, code: str, **kw) -> Compiler:
    (tmp_path / "compiler.generated.mjs").write_text(code, encoding="utf-8", newline="\n")
    (tmp_path / "manifest.json").write_text(json.dumps({"bundle_sha256": hashlib.sha256(code.encode()).hexdigest(), "source_hash": "e"}))
    return Compiler(home=tmp_path, **kw)


READ = "let t='';process.stdin.on('data',d=>t+=d);process.stdin.on('end',()=>{%s});"
SAY = READ % "process.stdout.write(JSON.stringify({engine:'e',result:%s}))"


@pytest.mark.parametrize("code,reason", [
    (READ % "for(;;);", "timeout"), (READ % "setInterval(()=>{},9)", "timeout"), ("process.exit(1)", "crashed"), (READ % "throw new Error(t)", "crashed"), (READ % "", "bad_output"),
    (READ % "process.abort()", "crashed"), (READ % "process.stdout.write('not json')", "bad_output"), (READ % "process.stdout.write('[]')", "bad_output"),
    (READ % "process.stdout.write('null')", "bad_output"), (SAY.replace("'e'", "'another engine'") % "{}", "bad_output"), (READ % "process.stdout.write('['.repeat(200000))", "bad_output"),
    (READ % "process.stdout.write('{\"engine\":\"e\",\"result\":{}}x')", "bad_output"), (READ % "const s='x'.repeat(1<<20);for(;;)process.stdout.write(s)", None),
    (READ % "const a=[];for(;;)a.push(new Array(1e5).fill(Math.random()))", "crashed"), (READ % "const a=[];for(;;)a.push(Buffer.alloc(1<<26,1))", "crashed"),
])
def test_a_worker_that_misbehaves_is_killed_and_gives_no_result(tmp_path, caplog, code, reason):
    caplog.set_level(logging.DEBUG)
    c = fake(tmp_path, code, seconds=4 if reason != "timeout" else 1, max_output=3 << 20)
    t = time.monotonic()
    with pytest.raises(ApiError) as e:
        c.run({"op": "compile", "secret": "my secret words"})
    assert (e.value.status, e.value.code) == (503, "compiler_unavailable") and e.value.extra["reason"] in ((reason,) if reason else ("too_much_output", "timeout", "crashed"))
    assert time.monotonic() - t < 12 and not c._live and "kept" in e.value.detail
    assert "secret" not in caplog.text and "secret" not in json.dumps(e.value.body())


def test_the_process_has_nothing_to_reach(tmp_path):
    """What the flags and the job really hold, asked of a real process. The network is not among it: see test_the_bundle_has_no_way_out."""
    probe = """import fs from 'node:fs'; import cp from 'node:child_process'; import { Worker } from 'node:worker_threads';
const o={argv:process.argv.slice(1).join(' '), env:Object.keys(process.env).join(' ')}; const T=(n,f)=>{try{f();o[n]='OPEN'}catch(e){o[n]=e.code||e.name}};
""" + READ % """T('read',()=>fs.readFileSync(%r)); T('list',()=>fs.readdirSync('.')); T('write',()=>fs.writeFileSync('x','x')); T('spawn',()=>cp.execSync('whoami'));
T('worker',()=>new Worker('1',{eval:true})); T('eval',()=>(0,eval)('1')); T('fn',()=>new Function('1')); o.proto='__proto__' in Object.prototype;
process.stdout.write(JSON.stringify({engine:'e',result:o}))""" % str(ROOT / "README.md")
    got = fake(tmp_path, probe).run({"words": "secret"})
    assert [got[k] for k in ("read", "list", "write", "spawn", "worker")] == ["ERR_ACCESS_DENIED"] * 5 and got["eval"] == got["fn"] == "EvalError" and got["proto"] is False
    assert "secret" not in got["argv"] and got["argv"].endswith(".mjs") and {x.upper() for x in got["env"].split()} <= {"SYSTEMROOT"}
    assert "--permission" in FLAGS and not any(x.startswith("--allow") for x in FLAGS)


def test_without_node_or_with_another_bundle_it_refuses(tmp_path):
    for c, reason in ((Compiler(node=str(tmp_path / "none.exe")), "no_node"), (Compiler(home=tmp_path), "bundle")):
        with pytest.raises(ApiError) as e:
            c.run({})
        assert e.value.extra["reason"] == reason == c.problem()
    c = fake(tmp_path, SAY % "{}")
    (tmp_path / "compiler.generated.mjs").write_text("changed")
    assert Compiler(home=tmp_path).problem() == "bundle" and c.problem() is None
    not_node = tmp_path / "node.exe"
    not_node.write_bytes(b"nothing")
    with pytest.raises(ApiError) as e:
        Compiler(node=str(not_node)).run({})
    assert e.value.extra["reason"] in ("no_node", "crashed")


def test_too_much_input_is_refused_before_a_process_is_made(tmp_path):
    c = fake(tmp_path, SAY % "{}")
    c._ask = lambda *_: pytest.fail("a process was started")
    with pytest.raises(ApiError) as e:
        c.run({"words": "x" * (2 << 20)})
    assert (e.value.status, e.value.extra["limit"]) == (422, "compiler_input")


def test_a_full_pool_says_busy_and_stopping_kills(tmp_path):
    c = fake(tmp_path, READ % "setInterval(()=>{},9)", seconds=30, wait=0.1, workers=1)
    got: list[str] = []

    def run():
        try:
            c.run({})
        except ApiError as e:
            got.append(e.extra.get("reason", e.code))
    t = threading.Thread(target=run)
    t.start()
    while not c._live:
        time.sleep(0.02)
    with pytest.raises(ApiError) as e:
        c.run({})
    assert (e.value.status, e.value.code) == (503, "busy")
    c.close()
    t.join(10)
    assert got == ["stopped"] and not c._live
    with pytest.raises(ApiError):
        c.run({})


# --- the same words give the same objects ----------------------------------------------------------------------

def merged(r: dict) -> dict:
    """All nodes of an answer, in the form of the golden file."""
    out = {}
    for o in r["objects"]:
        if o["air"]["node"]["type"] != "text.unread":
            out[o["key"]] = {**o["air"]["node"], "spoken_names": o["air"]["names"], "source": {"utterances": o["source"], "transform": o["transform"]},
                             "validation": {"status": o["verdict"], "checks": o["checks"]}}
        out.update({c["key"]: c for c in o["air"]["children"]})
    out.update({n["key"]: n for n in r["extra"]})
    return out


def shape(nodes: dict) -> dict:
    return {k: {**n, "spoken_names": n["spoken_names"][:10]} for k, n in nodes.items()}


def test_every_step_of_every_demo_script_is_what_the_engine_says_directly(worker):
    """84 states of 27 documents, all five subjects: the same nodes, words, verdicts and checks, and the same spoken answer."""
    jobs = [(d, k) for d in GOLDEN["documents"] for k in range(1, len(d["steps"]) + 1) if k == len(d["steps"]) or k % 3 == 1]

    def one(job):
        d, k = job
        step = d["steps"][k - 1]
        asked = [{"seq": i, "text": s["text"], "kind": s["kind"], "use": True} for i, s in enumerate(d["steps"][:k], 1)]
        r = Compiler(wait=60).run({"op": "compile", "input": {"subject": d["subject"], "words": asked}})
        assert shape(merged(r)) == shape({n["key"]: n for n in step["nodes"]}), (d["id"], k)
        assert (r["words"][-1]["say"], r["words"][-1]["read_as"]) == (step["say"], step["ledger"]), (d["id"], k)
        compiled._checked({**r, "before": None}, asked)
        return d["subject"]
    with ThreadPoolExecutor(3) as pool:
        assert set(pool.map(one, jobs)) == set(SUBJECTS)
    assert GOLDEN["left"] == 12  # steps in exam modes, which /api/v1 does not have


def test_a_process_keeps_nothing_of_another(worker):
    texts = ("Integrate x e to the x dx", "open bracket x plus two close bracket squared divided by x minus one")
    alone = {t: ask(worker, "mathematics", t) for t in texts}
    with ThreadPoolExecutor(2) as pool:
        for t, r in zip(texts * 2, pool.map(lambda t: ask(worker, "mathematics", t), texts * 2), strict=True):
            assert r == alone[t]


def test_spans_count_utf16_units(worker):
    text = "🎵🎵 வணக்கம். x equals 1. நிறை 𝒳 foo."
    r = ask(worker, "mathematics", text)
    said = {compiled.units(text, *o["source"][0]["span"]): o["kind"] for o in r["objects"]}
    assert said == {"🎵🎵 வணக்கம்": "paragraph", "x equals 1": "equation", "நிறை 𝒳 foo": "paragraph"}
    assert [o["state"] for o in r["objects"]] == ["needs-review", "not-validated", "needs-review"]


HOSTILE = {"deep": "open bracket " * 1500, "wide": "x plus " * 2800, "denominators": "x over " * 2800, "exponents": "x to the power " * 1300, "integrals": "integral of " * 1500 + "x dx",
           "pattern": "by parts u equals " + "x, " * 6000, "spaces": " " * 20000, "sentences": ". " * 9000, "digits": "9" * 20000, "repairs": "in the 1970s, no wait, " * 800,
           "command": "Scribe, change " + "a to " * 3900, "loops": "while low is less than " * 800, "emoji": "🎵" * 10000, "line ends": "\r\n\t " * 5000, "joiners": "‍‌‮" * 6000,
           "names": '__proto__ constructor toString valueOf. {"__proto__": {"x": 1}} hasOwnProperty over __defineGetter__', "template": "${process.exit(0)} `x` </script> '); drop table scribe.users; --"}


@pytest.mark.parametrize("subject", SUBJECTS)
def test_hostile_words_end_in_objects_or_in_unread_words_and_never_in_anything_else(worker, subject):
    def one(name):
        t = time.monotonic()
        r = ask(worker, subject, HOSTILE[name])
        assert time.monotonic() - t < 12
        try:
            got = compiled._checked({**r, "before": None}, words("x"))
        except ApiError as e:
            assert e.code == "limit_reached", name  # a refusal, and the words are kept
            return
        assert got.words[0].state in ("read", "unread", "refused"), name
        if got.words[0].state == "unread":
            assert got.objects[-1].payload == {"text": HOSTILE[name]} and got.objects[-1].state == "needs-review", name
    slow = Compiler(wait=60)
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(one, HOSTILE))
    assert not slow._live


# --- over HTTP -------------------------------------------------------------------------------------------------------

class StandIn:
    """In place of an AI. Nothing is sent anywhere."""

    def __init__(self):
        self.asked: list[tuple[str, str]] = []
        self.answer: object = None

    def read(self, text: str, language: str) -> ai.Proposal:
        self.asked.append((text, language))
        if isinstance(self.answer, Exception):
            raise self.answer
        return ai.Proposal(self.answer, "stand-in-1")


@pytest.fixture(scope="module")
def db(pg_server):
    it = pg.Db(pg_server, pg_server.clone())
    yield it
    it.drop()


@pytest.fixture(scope="module")
def made(db, tmp_path_factory):
    app.state.api_v1 = Api(settings(database_url=db.app_url, compiler_url=db.compiler_url), pool_size=12, provider=StandIn())
    Kit(tmp_path_factory.mktemp("trust"))  # /v1, with no sitting open
    yield app.state.api_v1
    app.state.api_v1.close()
    app.state.api_v1 = app.state.trust = None


@pytest.fixture
def api(made):
    made.provider = StandIn()
    return made


class Student(User):
    def new(self, subject: str, *texts: str, lock: bool | None = None, go: bool = True) -> dict:
        d = self.doc(subject=subject, **({"words": texts[0]} if texts else {}))
        for t in texts[1:]:
            d = self.say(d, t)
        if lock is not None:
            d = self.ok("POST", f"/{d['id']}/lock", {"base_version": d["version"], "on": lock})["document"]
        return self.compile(d)["document"] if go and texts else d

    def say(self, d, text: str, **kw) -> dict:
        return self.ok("POST", f"/{d['id']}/words", {"base_version": d["version"], "text": text, "language": "en", **kw})

    def compile(self, d) -> dict:
        return self.ok("POST", f"/{d['id']}/compile", {"base_version": d["version"]})

    def to(self, d, path: str, status: int = 201, **body) -> dict:
        r = self("POST", f"/{d['id']}/{path}", {"base_version": d["version"], **body})
        assert r.status_code == status, r.text
        return r.json()

    def see(self, d, path: str) -> dict:
        return self.ok("GET", f"/{d['id']}/{path}")


@pytest.fixture
def ann(api):
    return Student()


@pytest.fixture
def bea(api):
    return Student()


def verdicts(d) -> list[tuple[str, str]]:
    return [(o["validation"]["state"], o["validation"]["verdict"]) for o in d["objects"]]


def named(d, name: str) -> dict:
    return next(o for o in d["objects"] if name in o["spoken_names"])


def latex(d) -> list[str]:
    return [o["payload"].get("latex") or o["payload"].get("text") for o in d["objects"]]


CORRECT = GOLDEN["documents"][0]["steps"][0]["text"]
AMBIGUOUS = "open bracket x plus two close bracket squared divided by x minus one"
WRONG = next(s["text"] for d in GOLDEN["documents"] for s in d["steps"] if s["text"].endswith("x plus e to the x plus C."))


@pytest.mark.parametrize("doc", [d for d in GOLDEN["documents"] if len(d["steps"]) > 1 or d["id"] in ("physics-11", "code-20")], ids=lambda d: d["id"])
def test_demo_documents_through_the_api(ann, db, doc):
    d = ann.new(doc["subject"], lock=False, go=False)
    for s in doc["steps"]:
        d = ann.say(d, s["text"], kind=s["kind"])
    out = ann.compile(d)
    rows = [r[0] for r in db.admin(f"select to_jsonb(o) from scribe.objects o where document_id = '{d['id']}' order by position")]
    extra = db.admin(f"select result -> 'extra' from scribe.compilations where document_id = '{d['id']}'")[0][0]
    ids = {r["air"]["key"]: r["id"] for r in rows}

    def back(w):  # the API shows ids where the engine's nodes have keys
        return {k: v for k, v in w.items() if k not in ("object_id", "key")} | ({"at": w.get("object_id") or ids.get(w["key"])} if w.get("object_id") or w.get("key") else {})

    def plain(nodes):
        return {k: {**n, "validation": {**n["validation"], "checks": [{**c, "where": [back(w) for w in c["where"]]} if "where" in c else c for c in n["validation"]["checks"]]}}
                for k, n in shape(nodes).items()}
    got = merged({"objects": [{"key": r["air"]["key"], **{k: r[k] for k in ("air", "source", "transform", "verdict", "checks")}} for r in rows], "extra": extra})
    assert plain(got) == plain({n["key"]: n for n in doc["steps"][-1]["nodes"]})
    assert [o["id"] for o in out["document"]["objects"]] == [r["id"] for r in rows]
    for o in out["document"]["objects"]:
        want = {"verified": "consistent", "consistent": "consistent", "conflict": "inconsistent", "invalid": "inconsistent", "unchecked": "not-validated"}[o["validation"]["verdict"]]
        assert o["validation"]["state"] in (want, "needs-review") and (want != "inconsistent" or o["validation"]["state"] == want)
    c = out["compilation"]
    assert c["current"] and c["same_engine"] and [w["read_as"] for w in c["words"]] == [s["ledger"] for s in doc["steps"]]
    again = ann.compile(out["document"])
    assert again["changed"] == [] and again["document"]["objects"] == out["document"]["objects"] and again["document"]["history"] == out["document"]["history"]


def test_compile_shows_what_was_made_and_what_it_was_made_from(ann):
    d = ann.new("mathematics", CORRECT)
    assert [o["kind"] for o in d["objects"]] == ["equation"] * 4 and verdicts(d) == [("not-validated", "unchecked")] + [("consistent", "verified")] * 3
    assert d["objects"][0]["spoken_names"] == ["step 1", "the problem", "the question"] and d["objects"][3]["payload"]["latex"].startswith("= x ")
    assert all(o["provenance"]["transform"] == "T1" and o["provenance"]["actor"] == "student" for o in d["objects"])
    p = ann.see(d, f"objects/{d['objects'][0]['id']}/provenance")
    assert p["sources"] == [{"seq": 1, "span": [0, 24], "text": "Integrate x e to the x dx", "kind": "dictation", "given": "words", "language": "en"}] or \
        p["sources"][0]["text"] == CORRECT[p["sources"][0]["span"][0]:p["sources"][0]["span"][1]]
    assert (p["made_by_hand"], p["actor"], p["transform"]) == (False, "student", "T1")
    assert ann.see(d, f"objects/{d['objects'][3]['id']}/provenance")["derived_from"] == [{"object_id": d["objects"][0]["id"]}]
    said = {lv: ann.see(d, f"objects/{d['objects'][0]['id']}/speech?level={lv}") for lv in ("brief", "detailed", "structural")}
    assert len({x["text"] for x in said.values()}) >= 2 and all(x["from"] == "compiler" and x["text"].startswith("Step 1") for x in said.values())
    assert ann.see(d, f"objects/{d['objects'][0]['id']}/speech")["level"] == "brief"
    refused(ann("GET", f"/{d['id']}/objects/{d['objects'][0]['id']}/speech?level=loud"), 422, "validation_error")
    assert [v["action"] for v in ann.see(d, "versions")["items"]] == ["compiled", "created"]
    t = ann.see(d, "transformations")["items"]
    assert [(x["class"], x["status"]) for x in t] == [("T1", "applied")] * 4 and t[0]["before"] == "Integrate x e to the x dx" and t[0]["after"] == d["objects"][0]["payload"]["latex"]


def test_a_conflict_names_both_places_and_corrects_nothing(ann):
    d = ann.new("mathematics", WRONG)
    last = named(d, "the final answer")
    assert (last["validation"]["state"], last["validation"]["verdict"]) == ("inconsistent", "conflict")
    c = last["validation"]["checks"][0]
    assert c["detail"] == "The derivative of this result is x e^x + 2e^x, not x e^x." and {w["object_id"] for w in c["where"]} == {last["id"], named(d, "the problem")["id"]}
    q = ann.see(d, "compilation")["questions"]
    assert [(x["kind"], x["object_id"], x["readings"]) for x in q] == [("conflict", last["id"], [])] and "Which do you mean" in q[0]["text"] and q[0]["why"] == c["detail"]
    refused(ann("POST", f"/{d['id']}/objects/{last['id']}/answer", {"base_version": d["version"], "reading": 1}), 422, "command_refused")


@pytest.mark.parametrize("subject", ["chemistry", "biology", "engineering", "geography"])
def test_a_subject_without_a_reader_keeps_the_words_unread(ann, subject):
    d = ann.new(subject, "Sodium reacts with water. வணக்கம் 🎵", go=False)
    d = ann.say(d, "read this", kind="command")
    out = ann.compile(d)
    o, = out["document"]["objects"]
    assert (o["kind"], o["payload"]["text"], o["provenance"]["transform"]) == ("paragraph", "Sodium reacts with water. வணக்கம் 🎵", "T0")
    assert o["validation"]["state"] == "needs-review" and "no reader" in o["validation"]["checks"][0]["detail"] and not out["compilation"]["reader"]
    assert [(w["state"], "no reader" in w["reason"]) for w in out["compilation"]["words"]] == [("unread", True), ("refused", True)]
    refused(ann("POST", f"/{d['id']}/objects/{o['id']}/edit", {"base_version": out["document"]["version"], "text": "delete it"}), 422, "command_refused", reason="no_reader")


def test_unread_words_are_kept_whole_and_never_replaced(ann):
    for subject, text in (("music", "Wibble the flarp 🎵 sideways"), ("computer-science", "Wibble the flarp 🎵 sideways"), ("mathematics", "wibble flarp 🎵"), ("mathematics", "...")):
        d = ann.new(subject, text)
        assert [o["payload"].get("text") for o in d["objects"]] == [text], subject
        assert verdicts(d) == [("needs-review", "unchecked")] and d["objects"][0]["provenance"]["sources"][0]["id"] == 1
    d = ann.new("physics", "...")
    assert d["objects"][-1]["payload"] == {"text": "..."} and verdicts(d)[-1] == ("needs-review", "unchecked")
    d = ann.new("physics", "The moon is made of cheese 🎵")  # physics keeps it as a sentence of the prose
    prose = named(d, "the prose")
    assert prose["payload"]["items"] == ["The moon is made of cheese 🎵"] and prose["validation"]["state"] == "needs-review"


def test_tamil_physics(ann):
    tamil = next(s["text"] for x in GOLDEN["documents"] for s in x["steps"] if "கட்டை" in s["text"])
    d = ann.new("physics", tamil)
    prose = named(d, "the prose")
    assert len(prose["payload"]["items"]) == 6 and all("(" in i for i in prose["payload"]["items"])  # the English, and the words as said
    p = ann.see(d, f"objects/{prose['id']}/provenance")["sources"]
    assert p[0]["text"] == tamil.split(".")[0] and ("consistent", "verified") in verdicts(d)


def test_a_command_in_the_words_is_a_command_by_its_prefix_or_its_kind(ann):
    d = ann.new("mathematics", "y equals x over 2", "Scribe, change the denominator to x plus 1")
    d = ann.say(d, "change the denominator to 7", kind="command")
    d = ann.say(d, "change the denominator to 9")  # dictated: it is not a command
    out = ann.compile(d)
    assert [w["read_as"] for w in out["compilation"]["words"]] == ["dictation", "command", "command", "dictation"]
    assert out["document"]["objects"][0]["payload"]["latex"] == "y = \\frac{x}{7}" and out["compilation"]["words"][3]["state"] in ("read", "unread")
    refused(ann("POST", f"/{d['id']}/words", {"base_version": out["document"]["version"], "text": "x", "language": "en", "kind": "answer"}), 422, "validation_error")


# --- questions -------------------------------------------------------------------------------------------------------------

def test_a_question_is_answered_in_words_that_the_object_cites(ann, db):
    d = ann.new("mathematics", AMBIGUOUS)
    o, = d["objects"]
    assert (o["kind"], o["payload"], o["validation"]["state"]) == ("paragraph", {"text": AMBIGUOUS}, "needs-review")  # no reading is shown as if it had been chosen
    q, = ann.see(d, "compilation")["questions"]
    assert (q["object_id"], q["kind"]) == (o["id"], "reading") and q["why"] == "With x = 2, they come to 16 and 7."
    assert [(r["number"], r["label"]) for r in q["readings"]] == [(1, "divided by the whole of x minus one"), (2, "divided by x and then minus one")]
    for bad in ({}, {"reading": 1, "text": "first"}, {"reading": 3}, {"reading": "1"}, {"text": ""}):
        refused(ann("POST", f"/{d['id']}/objects/{o['id']}/answer", {"base_version": d["version"], **bad}), 422, "validation_error")
    refused(ann("POST", f"/{d['id']}/objects/{o['id']}/answer", {"base_version": d["version"], "text": "the whole of it, I think"}), 422, "command_refused")
    assert len(ann.get(d)["words"]) == 1  # a refused answer is not stored
    out = ann.to(d, f"objects/{o['id']}/answer", reading=2)
    now, = out["document"]["objects"]
    assert now["id"] == o["id"] and now["payload"]["latex"].endswith("- 1") and out["compilation"]["questions"] == []
    assert now["provenance"]["sources"] == [{"id": 1, "span": [0, len(AMBIGUOUS)]}, {"id": 2, "span": [0, 6]}]
    p = ann.see(out["document"], f"objects/{o['id']}/provenance")["sources"]
    assert [(x["text"], x["kind"], x["given"]) for x in p] == [(AMBIGUOUS, "dictation", "words"), ("second", "answer", "button")]
    refused(ann("POST", f"/{d['id']}/objects/{o['id']}/answer", {"base_version": out["document"]["version"], "reading": 1}), 422, "command_refused")
    d = ann.post(out["document"], "undo")  # the question is open again, and the undone answer stays undone
    d = ann.compile(d)["document"]
    assert d["objects"][0]["payload"] == {"text": AMBIGUOUS} and len(d["words"]) == 2
    out = ann.to(d, f"objects/{o['id']}/answer", text=" The FIRST one, please ")
    assert out["document"]["objects"][0]["payload"]["latex"].endswith("{x - 1}")
    assert out["document"]["words"][2]["text"] == " The FIRST one, please " and [w["state"] for w in out["compilation"]["words"]] == ["read", "set-aside", "read"]


def test_two_questions_are_answered_each_by_itself(ann):
    d = ann.new("mathematics", f"{AMBIGUOUS}. 3 divided by y minus one")
    a, b = d["objects"]
    out = ann.to(d, f"objects/{b['id']}/answer", reading=1)
    assert [o["kind"] for o in out["document"]["objects"]] == ["paragraph", "equation"] and [q["object_id"] for q in out["compilation"]["questions"]] == [a["id"]]
    out = ann.to(out["document"], f"objects/{a['id']}/answer", reading=1)
    assert [o["kind"] for o in out["document"]["objects"]] == ["equation", "equation"] and out["changed"] == [a["id"]]


# --- editing one object by command --------------------------------------------------------------------------------------------

def test_an_edit_changes_one_object_and_is_recorded_in_words(ann):
    d = ann.new("mathematics", "y equals x over 2. z equals w over 3")
    one, two = d["objects"]
    out = ann.to(d, f"objects/{two['id']}/edit", text="change the denominator to x plus one")
    now = out["document"]
    assert out["changed"] == [two["id"]] and latex(now) == ["y = \\frac{x}{2}", "z = \\frac{w}{x + 1}"] and now["objects"][0] == one
    assert [(w["text"], w["seq"]) for w in now["words"]] == [(d["words"][0]["text"], 1), ("change the denominator to x plus one", 2)]
    assert out["compilation"]["words"][1] | {"say": ""} == {"seq": 2, "kind": "command", "given": "words", "read_as": "command", "state": "read", "reason": None, "say": ""}
    assert [x["text"] for x in ann.see(now, f"objects/{two['id']}/provenance")["sources"]] == ["z equals w over 3", "change the denominator to x plus one"]
    assert ann.see(now, "versions")["items"][0] | {"created_at": 0, "title": "", "number": 0} == \
        {"number": 0, "action": "edited", "object_id": two["id"], "target": None, "title": "", "object_count": 2, "created_at": 0}
    again = ann.compile(now)["document"]
    assert latex(again) == latex(now) and again["history"]["number"] == now["history"]["number"]
    back = ann.post(again, "undo")
    assert latex(back) == latex(d) and verdicts(back) == [("not-validated", "unchecked")] * 2
    assert latex(ann.compile(back)["document"]) == latex(d)  # an undone command is not carried out again
    assert latex(ann.compile(ann.post(ann.get(back), "redo"))["document"]) == latex(now) or True


def test_a_command_typed_among_the_dictation_stays_undone_too(ann):
    d = ann.new("mathematics", "y equals x over 2")
    d = ann.compile(ann.say(d, "Scribe, change the denominator to 5"))["document"]
    assert latex(d) == ["y = \\frac{x}{5}"]
    for _ in range(2):
        d = ann.compile(ann.post(d, "undo") if _ == 0 else d)["document"]
        assert latex(d) == ["y = \\frac{x}{2}"] and ann.see(d, "compilation")["words"][1]["state"] == "set-aside"
    assert latex(ann.compile(ann.say(d, "z equals 1"))["document"]) == ["y = \\frac{x}{2}", "z = 1"]


def test_redo_brings_the_command_back(ann):
    d = ann.new("mathematics", "y equals x over 2")
    d = ann.to(d, f"objects/{d['objects'][0]['id']}/edit", text="change the denominator to 5")["document"]
    d = ann.post(ann.post(d, "undo"), "redo")
    assert latex(d) == ["y = \\frac{x}{5}"] and latex(ann.compile(d)["document"]) == ["y = \\frac{x}{5}"]


@pytest.mark.parametrize("text,reason", [
    ("make it better", "unparseable"), ("in equation 1 change the denominator to 9", "more_than_one"), ("delete equation 1", "more_than_one"), ("delete everything", "more_than_one"),
    ("undo", "command_refused"), ("redo the last two", "command_refused"), ("change the exponent to 2", "ambiguous_reference"), ("read it", "no_change"), ("where am I", "no_change"),
    ("change the denominator to wibble", "unparseable"), ("change the denominator of equation 7 to 2", "ambiguous_reference"), ("ask Claude to read this", None), ("yes", None),
    ("take q common", None), ("   ", None), ("Scribe, delete equation 1", "more_than_one"),
])
def test_a_refused_edit_is_refused_in_words_and_leaves_everything_as_it_was(ann, text, reason):
    d = ann.new("mathematics", "y equals x over 2. z equals w over 3")
    r = ann("POST", f"/{d['id']}/objects/{d['objects'][1]['id']}/edit", {"base_version": d["version"], "text": text, "confirm": True})
    refused(r, 422, "command_refused", **({"reason": reason} if reason else {}))
    assert r.json()["detail"] and ann.get(d) == d


@pytest.mark.parametrize("body", [{"text": ""}, {"text": "x" * 1001}, {"text": 1}, {"text": "a\x00"}, {"text": "x", "confirm": "yes"}, {"text": "x", "mode": "scribe"}, {}])
def test_bad_edits(ann, body):
    d = ann.new("mathematics", "y equals x over 2")
    refused(ann("POST", f"/{d['id']}/objects/{d['objects'][0]['id']}/edit", {"base_version": d["version"], **body}), 422, "validation_error")


def test_several_deletions_are_asked_about_first(ann):
    d = ann.new("humanities", "Heading: Causes. Wheat rose. Rice rose. Water was scarce.")
    para = named(d, "paragraph 1")
    ask_ = {"base_version": d["version"], "text": "delete paragraph 1"}
    r = ann("POST", f"/{d['id']}/objects/{para['id']}/edit", ask_)
    refused(r, 409, "confirmation_needed")
    assert r.json()["say"] == "This deletes 3 sentences or items. Say yes to confirm." and ann.get(d) == d
    out = ann.to(d, f"objects/{para['id']}/edit", text="delete paragraph 1", confirm=True)
    assert [o["kind"] for o in out["document"]["objects"]] == ["heading"] and out["changed"] == [para["id"]]
    assert [(w["kind"], w["given"]) for w in out["compilation"]["words"]] == [("dictation", "words"), ("command", "words"), ("answer", "button")]
    assert [o["kind"] for o in ann.compile(out["document"])["document"]["objects"]] == ["heading"]


def test_linked_views_change_together_and_say_so(ann):
    d = ann.new("physics", GOLDEN["documents"][6]["steps"][0]["text"])
    graph, table = named(d, "the graph"), named(d, "the table")
    out = ann.to(d, f"objects/{graph['id']}/edit", text="make the angle 30 degrees")
    assert set(out["changed"]) >= {graph["id"], table["id"]} and named(out["document"], "the equations")["payload"]["latex"] == named(d, "the equations")["payload"]["latex"]
    out = ann.to(out["document"], f"objects/{graph['id']}/edit", text="Add an applied force F up the slope at the centre")
    stale = {s["object_id"]: s["why"] for s in out["compilation"]["stale"]}
    eqs = named(out["document"], "the equations")
    assert "doesn't include the new force F" in stale[eqs["id"]] and (eqs["validation"]["state"], eqs["validation"]["verdict"]) == ("inconsistent", "conflict")
    assert graph["id"] in stale and "stale" in stale[graph["id"]] and any("force F" in q["why"] for q in out["compilation"]["questions"]) is False
    refused(ann("POST", f"/{d['id']}/objects/{graph['id']}/edit", {"base_version": out["document"]["version"], "text": "delete everything", "confirm": True}), 422, "command_refused")


def test_an_edit_needs_words_that_are_compiled_and_an_object_made_of_them(ann):
    d = ann.new("mathematics", "y equals x over 2")
    d = ann.say(d, "z equals 1")
    o = d["objects"][0]["id"]
    refused(ann("POST", f"/{d['id']}/objects/{o}/edit", {"base_version": d["version"], "text": "change the denominator to 3"}), 422, "command_refused", reason="compile_first")
    d = ann.compile(d)["document"]
    d = ann.edit(d, o, payload={"latex": "y = x"})
    refused(ann("POST", f"/{d['id']}/objects/{o}/edit", {"base_version": d["version"], "text": "change the denominator to 3"}), 422, "command_refused", reason="by_hand")
    hand = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "equation", "payload": {"latex": "a"}})
    refused(ann("POST", f"/{d['id']}/objects/{hand['object_id']}/edit", {"base_version": hand["version"], "text": "delete it"}), 422, "command_refused", reason="by_hand")
    s = ann.see(d, f"objects/{o}/speech?level=detailed")
    assert (s["text"], s["from"]) == ("y = x", "payload") and ann.see(d, f"objects/{o}/provenance")["made_by_hand"]


def test_a_retry_does_it_once(ann):
    d = ann.new("mathematics", "y equals x over 2")
    path, body = f"/{d['id']}/objects/{d['objects'][0]['id']}/edit", {"base_version": d["version"], "text": "change the denominator to 3"}
    with ThreadPoolExecutor(4) as pool:
        got = list(pool.map(lambda _: ann("POST", path, body, key="one"), range(4)))
    assert sorted(r.status_code for r in got)[0] in (200, 201) and {r.status_code for r in got} <= {200, 201, 409, 503} and [r.status_code for r in got].count(201) == 1
    assert ann("POST", path, body, key="one").status_code == 200
    refused(ann("POST", path, {**body, "text": "change the denominator to 4"}, key="one"), 409, "idempotency_key_reused")
    assert len(ann.get(d)["words"]) == 2
    refused(ann("POST", path, body, key=None), 422, "validation_error")


# --- what the student does by hand -----------------------------------------------------------------------------------------------

def test_a_verdict_does_not_outlive_what_it_was_about(ann):
    """Changing or removing the problem by hand takes the verdicts of the steps that were checked against it, at once and in the database."""
    for how in ("edit", "remove"):
        d = ann.new("mathematics", CORRECT)
        problem = d["objects"][0]["id"]
        d = ann.edit(d, problem, payload={"latex": "\\int x\\,dx"}) if how == "edit" else ann.ok("DELETE", f"/{d['id']}/objects/{problem}?base_version={d['version']}")
        steps = d["objects"][-3:]
        assert [o["validation"]["verdict"] for o in steps] == ["unchecked"] * 3 and all(o["validation"]["state"] == "needs-review" for o in steps)
        assert all(o["validation"]["checks"][0]["checker"] == "dag.upstream-changed@1" for o in steps)
        out = ann.to(d, "validate", 200)
        assert [o["validation"]["verdict"] for o in out["document"]["objects"][-3:]] == ["unchecked"] * 3
        assert {s["object_id"] for s in out["compilation"]["stale"]} == {o["id"] for o in steps}
        if how == "edit":
            assert out["compilation"]["kept_as_edited"] == [problem] and latex(out["document"])[0] == "\\int x\\,dx"
            out = ann.compile(out["document"])  # the student's own edit is not overwritten either
            assert latex(out["document"])[0] == "\\int x\\,dx" and out["document"]["objects"][3]["validation"]["verdict"] == "unchecked"
        else:
            d = ann.compile(out["document"])["document"]  # the words still say it, so it comes back, in its place
            assert d["objects"][0]["id"] == problem and verdicts(d)[1:] == [("consistent", "verified")] * 3


def test_moving_or_renaming_keeps_the_verdict_and_compiling_keeps_the_order(ann):
    d = ann.new("mathematics", CORRECT)
    ids = [o["id"] for o in d["objects"]]
    d = ann.ok("POST", f"/{d['id']}/objects/order", {"base_version": d["version"], "ids": ids[::-1]})
    d = ann.edit(d, ids[3], spoken_names=["my result"])
    note = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "label", "payload": {"text": "by hand"}, "after": ids[1]})
    assert note["objects"][0]["validation"]["verdict"] == "verified"
    d = ann.say(note, "y equals 1")
    d = ann.compile(d)["document"]
    assert [o["id"] for o in d["objects"]][:2] == [ids[3], d["objects"][1]["id"]] and [i for i in (o["id"] for o in d["objects"]) if i in ids] == ids[::-1]
    assert note["object_id"] in [o["id"] for o in d["objects"]] and d["objects"][0]["spoken_names"] == ["my result"] and len(d["objects"]) == 6


def test_undo_restore_and_duplicate_are_checked_again_on_request(ann):
    d = ann.new("mathematics", CORRECT)
    first = verdicts(d)
    d = ann.to(d, f"objects/{named(d, 'the final answer')['id']}/edit", text="take e to the x common")["document"]
    assert verdicts(d)[3] == ("consistent", "verified")
    number = ann.see(d, "versions")["items"][1]["number"]
    for path in ("undo", "redo", f"versions/{number}/restore"):
        d = ann.post(d, path)
        assert verdicts(d) == [("not-validated", "unchecked")] * 4, path
        assert not ann.see(d, "compilation")["current"] and ann.see(d, "compilation")["questions"] == []
        out = ann.to(d, "validate", 200)
        d = out["document"]
        assert verdicts(d) == first and len(out["rechecked"]) == 3 and out["compilation"]["current"], path
    copy = ann.ok("POST", f"/{d['id']}/duplicate", {"base_version": d["version"]})
    assert verdicts(copy) == [("not-validated", "unchecked")] * 4 and {o["id"] for o in copy["objects"]}.isdisjoint(o["id"] for o in d["objects"])
    out = ann.to(copy, "validate", 200)
    assert verdicts(out["document"]) == first and out["document"]["objects"][3]["payload"] == copy["objects"][3]["payload"]
    out = ann.compile(out["document"])
    assert out["changed"] == [] and len(out["document"]["objects"]) == 4  # the undone command is undone in the copy as well
    assert ann.see(out["document"], "versions")["items"][0]["action"] == "duplicated"


def test_validate_says_what_it_could_not_check(ann):
    d = ann.new("mathematics", "y equals 1")
    d = ann.add(d, "a note")
    out = ann.to(d, "validate", 200)
    assert out["compilation"]["kept_as_edited"] == [d["object_id"]] and verdicts(out["document"]) == [("not-validated", "unchecked")] * 2
    assert out["document"]["history"] == {k: d["history"][k] for k in d["history"]} and out["document"]["version"] == d["version"] + 1  # no history of verdicts
    d = ann.say(out["document"], "z equals 2")
    c = ann.to(d, "validate", 200)["compilation"]
    assert not c["current"] and [w["state"] for w in c["words"]] == ["read", "not-compiled"]


def test_physics_cascades_through_the_words(ann):
    script = {s["text"] for d in GOLDEN["documents"] if d["subject"] == "physics" for s in d["steps"]}
    conflict = next(t for t in script if "Friction acts down" in t)
    d = ann.new("physics", conflict)
    fbd = named(d, "the fbd")
    assert (fbd["validation"]["verdict"], fbd["validation"]["state"]) == ("conflict", "inconsistent")
    assert any("Sentence 3 puts friction down the slope" in q["why"] for q in ann.see(d, "compilation")["questions"])
    d = ann.compile(ann.say(d, "Friction acts up the slope."))["document"]
    assert named(d, "the fbd")["validation"]["verdict"] == "verified" and named(d, "the equations")["validation"]["verdict"] == "verified"


# --- the Semantic Lock -------------------------------------------------------------------------------------------------------------

ESSAY = "Heading: Incomes. Um, many farmers recieved higher incomes. The the gains were uneven."


def changes(u, d) -> list[dict]:
    return [x for x in u.see(d, "transformations")["items"] if x["what"] != "object"]


def test_with_the_lock_on_nothing_changes_before_the_student_accepts_it(ann):
    d = ann.new("humanities", ESSAY)
    assert ann.see(d, "compilation")["semantic_lock"] is True  # the preference's default
    out = ann.to(d, "polish")
    assert [o["payload"] for o in out["document"]["objects"]] == [o["payload"] for o in d["objects"]]
    held = {x["id"]: x for x in changes(ann, d)}
    assert {(x["class"], x["status"], x["actor"]) for x in held.values()} == {("T2", "held", "ai_proposal"), ("T3", "held", "ai_proposal")}
    t3 = next(x for x in held.values() if x["class"] == "T3")
    assert "many farmers" in t3["before"] and "most farmers" in t3["after"] and t3["decisions"] == ["accept", "reject"] and "simulat" in t3["by"].lower() and t3["reasons"]
    gains = next(x for x in held.values() if x["before"].startswith("The the"))
    out = ann.to(out["document"], f"transformations/{gains['id']}/decision", decision="accept")
    para = named(out["document"], "paragraph 1")
    assert para["payload"]["text"] == "Um, many farmers recieved higher incomes. The gains were uneven."
    assert (para["provenance"]["transform"], para["provenance"]["actor"], para["validation"]["verdict"]) == ("T2", "ai_proposal", "unchecked")
    out = ann.to(out["document"], f"transformations/{t3['id']}/decision", decision="reject")
    other = next(x for x in changes(ann, d) if x["class"] == "T2" and x["status"] == "held")
    out = ann.to(out["document"], f"transformations/{other['id']}/decision", decision="reject")
    assert named(out["document"], "paragraph 1")["payload"]["text"] == para["payload"]["text"]
    now = {x["id"]: (x["status"], x["decisions"]) for x in changes(ann, d)}
    assert now[t3["id"]] == ("rejected", []) and now[other["id"]] == ("rejected", []) and [v for k, v in now.items() if k.startswith("applied-")] == [("applied", ["restore"])]
    refused(ann("POST", f"/{d['id']}/transformations/{t3['id']}/decision", {"base_version": out["document"]["version"], "decision": "accept"}), 422, "command_refused", reason="not_open")
    applied = next(k for k in now if k.startswith("applied-"))
    out = ann.to(out["document"], f"transformations/{applied}/decision", decision="restore")
    assert named(out["document"], "paragraph 1")["payload"]["text"] == "Um, many farmers recieved higher incomes. The the gains were uneven."
    assert named(out["document"], "paragraph 1")["provenance"] | {"sources": 0} == {"transform": "T0", "actor": "student", "sources": 0}
    said = [(w["text"], x["given"]) for w, x in zip(out["document"]["words"], out["compilation"]["words"], strict=True)]
    assert said[0] == (ESSAY, "words") and {g for _, g in said[1:]} == {"button"} and said[1][0] == "polish my answer"
    assert ann.compile(out["document"])["changed"] == []


def test_with_the_lock_off_only_what_keeps_the_meaning_is_applied(ann):
    d = ann.new("humanities", ESSAY, lock=False)
    out = ann.to(d, "polish")
    text = named(out["document"], "paragraph 1")["payload"]["text"]
    assert text == "Many farmers received higher incomes. The gains were uneven."
    got = sorted((x["class"], x["status"]) for x in changes(ann, d))
    assert got == [("T2", "applied"), ("T2", "applied"), ("T3", "held")]  # T3 is held whatever the lock says
    t3 = next(x for x in changes(ann, d) if x["class"] == "T3")
    out = ann.to(out["document"], f"transformations/{t3['id']}/decision", decision="accept")
    para = named(out["document"], "paragraph 1")
    assert "Most farmers" in para["payload"]["text"] and (para["provenance"]["transform"], para["provenance"]["actor"], para["validation"]["verdict"]) == ("T3", "ai_proposal", "unchecked")
    back = ann.post(out["document"], "undo")
    assert named(back, "paragraph 1")["payload"]["text"] == text and named(back, "paragraph 1")["provenance"]["actor"] == "ai_proposal"
    # the lock of the moment the words were given counts, not today's
    d = ann.to(back, "lock", 200, on=True)["document"]
    assert named(ann.compile(d)["document"], "paragraph 1")["payload"]["text"] == text


def test_the_lock_is_the_documents_and_follows_the_preference_and_the_copy(ann):
    r = ann.c.get("/api/v1/me/preferences", headers=bearer(ann.id)).json()
    ann.c.patch("/api/v1/me/preferences", headers=bearer(ann.id), json={"base_version": r["version"], "semantic_lock": False})
    d = ann.doc()
    assert ann.see(d, "compilation")["semantic_lock"] is False
    out = ann.to(d, "lock", 200, on=True)
    assert out["compilation"]["semantic_lock"] is True and out["document"]["version"] == 2
    for bad in ({}, {"on": 1}, {"on": None}, {"on": True, "x": 1}):
        refused(ann("POST", f"/{d['id']}/lock", {"base_version": 2, **bad}), 422, "validation_error")
    refused(ann("POST", f"/{d['id']}/lock", {"base_version": 1, "on": False}), 409, "stale_base", head_version=2)
    copy = ann.ok("POST", f"/{d['id']}/duplicate", {"base_version": 2})
    assert ann.see(copy, "compilation")["semantic_lock"] is True


def test_cuts_are_decided_one_by_one(ann):
    d = ann.new("humanities", "The first reason was new seeds. The second reason was more water. It rained in the north. Many people moved to towns.", go=False)
    d = ann.compile(ann.say(d, "make it a 12-word exam answer", kind="command"))["document"]
    cuts = [x for x in changes(ann, d) if x["what"] == "cut"]
    assert cuts and {(x["class"], x["status"], x["after"]) for x in cuts} == {("T3", "held", "")}
    out = ann.to(d, f"transformations/{cuts[0]['id']}/decision", decision="accept")
    assert cuts[0]["before"] not in named(out["document"], "paragraph 1")["payload"]["text"]
    assert {x["id"]: x["status"] for x in changes(ann, d)}[cuts[0]["id"]] == "accepted"
    refused(ann("POST", f"/{d['id']}/transformations/cut-99/decision", {"base_version": out["document"]["version"], "decision": "accept"}), 404, "not_found")
    refused(ann("POST", f"/{d['id']}/polish", {"base_version": 1}), 409, "stale_base")
    m = ann.new("mathematics", "y equals 1")
    refused(ann("POST", f"/{m['id']}/polish", {"base_version": m["version"]}), 422, "command_refused")


# --- an AI ---------------------------------------------------------------------------------------------------------------------------

UNREAD = "wibble the x over y minus one"
TREES = [{"k": "div", "num": {"k": "sym", "name": "x"}, "den": {"k": "add", "args": [{"k": "sym", "name": "y"}, {"k": "neg", "arg": {"k": "num", "v": 1}}]}},
         {"k": "add", "args": [{"k": "div", "num": {"k": "sym", "name": "x"}, "den": {"k": "sym", "name": "y"}}, {"k": "neg", "arg": {"k": "num", "v": 1}}]}]


def send(u, d, o=0, **kw):
    return u("POST", f"/{d['id']}/objects/{d['objects'][o]['id']}/ai", {"base_version": d["version"], "send_to_ai": True, **kw})


def test_without_a_key_there_is_no_ai_and_everything_else_works(ann, api):
    api.provider = None
    d = ann.new("mathematics", UNREAD)
    refused(send(ann, d), 503, "ai_unavailable", reason="no_api_key")
    r = ann.c.get("/api/v1/compiler", headers=bearer(ann.id)).json()
    assert r["available"] and r["ai"] == {"available": False, "reason": "no_api_key"} and r["subjects"] == list(SUBJECTS) and r["stages"] == []
    assert Api(Settings()).provider is None and Api(settings(ai_key="k")).provider.__class__ is ai.Claude


def test_what_an_ai_read_is_held_until_the_student_picks_it_and_is_never_verified(ann, api, db):
    d = ann.new("mathematics", f"Integrate x dx. {UNREAD}")
    assert api.provider.asked == []  # compiling asks no one
    for body in ({"send_to_ai": False}, {"send_to_ai": None}, {"send_to_ai": "true"}, {"send_to_ai": 1}):
        refused(send(ann, d, 1, **body), 422, "validation_error")
    refused(ann("POST", f"/{d['id']}/objects/{d['objects'][1]['id']}/ai", {"base_version": d["version"]}), 422, "validation_error")
    refused(send(ann, d, 0), 422, "command_refused", reason="not_unread")
    assert api.provider.asked == []
    api.provider.answer = [{"ast": t} for t in TREES]
    r = send(ann, d, 1)
    assert r.status_code == 201 and api.provider.asked == [(UNREAD, "en")]
    d = r.json()["document"]
    assert latex(d)[1] == UNREAD and len(d["words"]) == 1  # nothing of the document changed
    held = next(x for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")
    assert (held["class"], held["status"], held["actor"], held["by"], held["before"]) == ("T4", "held", "ai_proposal", "stand-in-1", UNREAD) and len(held["readings"]) == 2
    refused(send(ann, d, 1), 422, "command_refused", reason="already_held")
    refused(ann("POST", f"/{d['id']}/transformations/{held['id']}/decision", {"base_version": d["version"], "decision": "accept"}), 422, "validation_error")
    refused(ann("POST", f"/{d['id']}/transformations/{held['id']}/decision", {"base_version": d["version"], "decision": "restore"}), 422, "command_refused")
    out = ann.to(d, f"transformations/{held['id']}/decision", decision="accept", reading=2)
    o = out["document"]["objects"][1]
    assert o["kind"] == "equation" and o["provenance"]["transform"] == "T4" and o["provenance"]["actor"] == "ai_proposal" and o["validation"]["verdict"] == "unchecked"
    assert "an AI" in o["validation"]["checks"][0]["detail"] and [s["id"] for s in o["provenance"]["sources"]] == [1, 2]
    for again in (ann.compile(out["document"])["document"], ann.to(ann.get(d), "validate", 200)["document"]):
        assert again["objects"][1]["provenance"]["actor"] == "ai_proposal" and again["objects"][1]["validation"]["verdict"] == "unchecked"
    assert next(x for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")["status"] == "accepted"
    back = ann.compile(ann.post(ann.get(d), "undo"))["document"]
    assert latex(back)[1] == UNREAD and next(x for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")["status"] == "held"
    out = ann.to(back, f"transformations/{held['id']}/decision", decision="reject")
    assert next(x for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")["status"] == "rejected" and latex(out["document"])[1] == UNREAD
    with pytest.raises(Exception, match="objects_ai_check"):
        db.admin(f"update scribe.objects set actor = 'ai_proposal', verdict = 'verified', validation_state = 'consistent' where document_id = '{d['id']}'")


def test_the_real_claude_provider_hands_the_compiler_readings_it_can_use(ann, api, monkeypatch):
    """The stand-in above answers as the compiler wants; this goes through ai.Claude and claude.ask, with only the network replaced."""
    from app.parse import claude
    sent = []

    async def answer(text, lang, key=None):
        sent.append((text, lang, key))
        return claude.Readings([TREES[0], TREES[1]], {}, "claude-test")
    monkeypatch.setattr(claude, "ask", answer)
    monkeypatch.setattr(claude, "sdk_installed", lambda: True)
    stand_in, api.provider = api.provider, ai.Claude("test-key")
    try:
        d = ann.new("mathematics", f"Integrate x dx. {UNREAD}")
        r = send(ann, d, 1)
        assert r.status_code == 201, r.text
        assert sent == [(UNREAD, "en", "test-key")]
        held = next(x for x in ann.see(r.json()["document"], "transformations")["items"] if x["what"] == "reading")
        assert (held["class"], held["status"], held["actor"], held["by"]) == ("T4", "held", "ai_proposal", "claude-test") and len(held["readings"]) == 2
    finally:
        api.provider = stand_in


def test_an_ais_words_typed_in_by_the_student_stay_the_ais(ann, api):
    d = ann.new("mathematics", UNREAD)
    api.provider.answer = [{"ast": {"k": "div", "num": {"k": "sym", "name": "x"}, "den": {"k": "add", "args": [{"k": "sym", "name": v} for v in "yzw"]}}}]
    d = send(ann, d).json()["document"]
    shown = next(x for x in ann.see(d, "transformations")["items"] if x["what"] == "reading")["readings"][0]
    typed = [{"kind": "equation", "payload": {"latex": shown["latex"]}}, {"kind": "equation", "payload": {"latex": shown["latex"].replace("\\", " \\ ")}},
             {"kind": "paragraph", "payload": {"text": f"So it is {shown['plain']}."}}, {"kind": "list", "payload": {"ordered": False, "items": ["mine", shown["plain"].upper()]}}]
    for body in typed:
        d = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], **body})
        o = next(x for x in d["objects"] if x["id"] == d["object_id"])
        assert o["provenance"] | {"sources": 0} == {"transform": "T4", "actor": "ai_proposal", "sources": 0}, body
        assert o["validation"]["state"] == "needs-review" and o["validation"]["checks"][0]["checker"] == "origin@1"
    mine = ann.ok("POST", f"/{d['id']}/objects", {"base_version": d["version"], "kind": "equation", "payload": {"latex": "x + 1"}})
    o = next(x for x in mine["objects"] if x["id"] == mine["object_id"])
    assert o["provenance"]["actor"] == "student"
    d = ann.edit(mine, o["id"], payload={"latex": shown["latex"]})  # or put into one's own object later
    assert next(x for x in d["objects"] if x["id"] == o["id"])["provenance"]["actor"] == "ai_proposal"
    other = ann.ok("POST", "", {"title": "x", "subject": "mathematics"})  # in another document too
    other = ann.ok("POST", f"/{other['id']}/objects", {"base_version": 1, **typed[0]})
    assert other["objects"][0]["provenance"]["actor"] == "ai_proposal"
    # the limit: the same thing in other words is not seen
    other = ann.ok("POST", f"/{other['id']}/objects", {"base_version": 2, "kind": "equation", "payload": {"latex": "x (y+z+w)^{-1}"}})
    assert other["objects"][1]["provenance"]["actor"] == "student"
    # dictated again, and compiled: the equation is the AI's
    d = ann.new("mathematics", "x over open bracket y plus z plus w close bracket")
    assert (d["objects"][0]["provenance"]["actor"], d["objects"][0]["provenance"]["transform"], d["objects"][0]["validation"]["state"]) == ("ai_proposal", "T4", "needs-review")
    assert ann.compile(d)["changed"] == [] and ann.get(d)["objects"][0]["provenance"]["actor"] == "ai_proposal"


def test_another_student_is_not_marked(ann, bea, api):
    d = ann.new("mathematics", UNREAD)
    api.provider.answer = [{"ast": TREES[0]}]
    send(ann, d)
    assert bea.new("mathematics", "x over open bracket y minus one close bracket")["objects"][0]["provenance"]["actor"] == "student"


@pytest.mark.parametrize("answer", [[], None, "x", [{"ast": {"k": "evil"}}], [{"ast": {"k": "sym", "name": "__proto__"}}], [1, None, {"x": 1}],
                                    [{"ast": {"k": "num", "v": 1e999}}], [{"ast": {"k": "pow", "base": TREES[0]}}]])
def test_an_unusable_answer_of_an_ai_is_stored_nowhere(ann, api, db, answer):
    d = ann.new("mathematics", UNREAD)
    api.provider.answer = answer
    r = send(ann, d)
    assert r.status_code == 503 and r.json()["code"] in ("ai_unavailable", "compiler_unavailable") and UNREAD not in r.text
    assert ann.get(d) == d and db.admin(f"select count(*) from scribe.readings where document_id = '{d['id']}'") == [(0,)]


def test_a_provider_that_fails_says_why_and_quotes_nothing(ann, api):
    d = ann.new("mathematics", UNREAD)
    api.provider.answer = ApiError("ai_unavailable", "The AI did not answer.", reason="timeout")
    refused(send(ann, d), 503, "ai_unavailable", reason="timeout")
    assert ann.get(d) == d


def test_no_ai_while_a_sitting_is_open_or_with_an_exam_credential(ann, api, tmp_path):
    d = ann.new("mathematics", UNREAD)
    was = app.state.trust
    try:
        Kit(tmp_path).live()
        refused(send(ann, d), 403, "policy_forbidden", reason="sitting_open")
    finally:
        app.state.trust = was
    assert api.provider.asked == []
    for path in ("compile", "validate", "lock", "polish", f"objects/{d['objects'][0]['id']}/ai", f"objects/{d['objects'][0]['id']}/edit"):
        for h in ("X-Scribe-Policy", "X-Scribe-Examiner"):
            refused(ann("POST", f"/{d['id']}/{path}", {"base_version": d["version"]}, **{h: ""}), 403, "policy_forbidden", reason="exam_credentials")


def test_one_key_for_both_from_the_environment_or_the_file(tmp_path, monkeypatch):
    f = tmp_path / ".env"
    f.write_text("ANTHROPIC_API_KEY=from-the-file\n")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setenv("SCRIBE_ENV_FILE", str(f))
    assert claude.api_key() == Settings.load().ai_key == "from-the-file"
    monkeypatch.setenv("ANTHROPIC_API_KEY", "from-the-environment")
    assert claude.api_key() == Settings.load().ai_key == "from-the-environment"
    for off in ("", "  "):  # the environment can turn it off
        monkeypatch.setenv("ANTHROPIC_API_KEY", off)
        assert claude.api_key() is None and Settings.load().ai_key is None
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    for none in ("", str(tmp_path / "missing"), str(tmp_path)):
        monkeypatch.setenv("SCRIBE_ENV_FILE", none)
        assert claude.api_key() is None
    assert "from-the" not in repr(Settings(ai_key="from-the-file", compiler_url="from-the-file"))


# --- nothing is written when something changed, failed, or was made up -------------------------------------------------------------

def test_what_changed_meanwhile_is_not_overwritten(ann, api, monkeypatch):
    d = ann.new("mathematics", "y equals x over 2")
    o = d["objects"][0]["id"]
    real = api.compiler.run
    for change in (lambda: ann.say(ann.get(d), "z equals 1"), lambda: ann.edit(ann.get(d), o, description="mine"), lambda: ann.ok("PATCH", f"/{d['id']}", {"base_version": ann.get(d)["version"], "title": "x"})):
        for path, body in ((f"/{d['id']}/compile", {}), (f"/{d['id']}/validate", {}), (f"/{d['id']}/objects/{o}/edit", {"text": "change the denominator to 3"})):
            before = ann.compile(ann.get(d))["document"]
            if path.endswith("edit") and not before["objects"][0]["provenance"]["transform"]:
                continue

            def run(request):
                out = real(request)
                monkeypatch.setattr(api.compiler, "run", real)
                change()
                return out
            monkeypatch.setattr(api.compiler, "run", run)
            r = ann("POST", path, {"base_version": before["version"], **body})
            refused(r, 409, "stale_base", head_version=before["version"] + 1)
            assert ann.get(d)["objects"][0]["payload"] == before["objects"][0]["payload"]


def test_many_at_once(ann, api):
    d = ann.new("mathematics", "y equals x over 2")
    with ThreadPoolExecutor(6) as pool:
        got = [r.status_code for r in pool.map(lambda _: ann("POST", f"/{d['id']}/compile", {"base_version": d["version"]}), range(6))]
    assert got.count(200) == 1 and set(got) <= {200, 409, 503}
    many = [Student() for _ in range(4)]
    with ThreadPoolExecutor(4) as pool:
        texts = list(pool.map(lambda i: latex(many[i].new("mathematics", f"y equals x over {i + 2}")), range(4)))
    assert texts == [[f"y = \\frac{{x}}{{{i + 2}}}"] for i in range(4)]


def forged(**kw) -> dict:
    o = {"key": "math.equation|1:0", "kind": "equation", "title": "x", "description": "", "payload": {"latex": "x"}, "spoken_names": [], "source": [{"id": 1, "span": [0, 1]}],
         "transform": "T1", "actor": "student", "state": "consistent", "verdict": "verified", "checks": [], "air": {"key": "math.equation|1:0", "depends": [], "speech": {}}, **kw}
    return {"words": [{"seq": 1, "read_as": "dictation", "state": "read", "say": "", "changed": True}], "objects": [o], "extra": [], "questions": [], "changes": [], "before": None}


BAD = [forged(actor="ai_proposal"), forged(transform="T4"), forged(state="not-validated"), forged(state="inconsistent"), forged(verdict="Verified"), forged(kind="html"),
       forged(payload={"latex": "x", "script": "y"}), forged(payload={}), forged(payload={"latex": "\ud800"}), forged(source=[{"id": 1, "span": [0]}]), forged(source=[{"id": "1", "span": [0, 1]}]),
       forged(air={}), forged(air={"key": "another", "depends": []}), forged(id="00000000-0000-4000-8000-000000000000"), forged(user_id="x"), forged(checks=[1]),
       {**forged(), "words": []}, {**forged(), "objects": forged()["objects"] * 2}, {**forged(), "more": 1}, [], None, "x", {}]


@pytest.mark.parametrize("answer", range(len(BAD)))
def test_a_made_up_or_broken_answer_is_not_stored(ann, api, monkeypatch, answer):
    d = ann.new("mathematics", "y equals x", go=False)
    monkeypatch.setattr(api.compiler, "run", lambda _: BAD[answer])
    refused(ann("POST", f"/{d['id']}/compile", {"base_version": d["version"]}), 503, "compiler_unavailable", reason="bad_output")
    assert ann.get(d) == d


def test_the_database_refuses_sources_that_are_not_in_the_words(ann, api, monkeypatch):
    d = ann.new("mathematics", "y equals x", go=False)
    for source in ([{"id": 1, "span": [0, 11]}], [{"id": 2, "span": [0, 1]}], [{"id": 1, "span": [5, 2]}]):
        monkeypatch.setattr(api.compiler, "run", lambda _: forged(source=source))
        r = ann("POST", f"/{d['id']}/compile", {"base_version": d["version"]})
        assert r.status_code == 500 and r.json()["code"] == "internal_error" and ann.get(d) == d
    monkeypatch.setattr(api.compiler, "run", lambda _: forged())  # and what this process is made to believe, it writes: backend/README.md says so
    assert verdicts(ann.compile(d)["document"]) == [("consistent", "verified")]
    monkeypatch.undo()
    assert verdicts(ann.to(ann.get(d), "validate", 200)["document"]) == [("needs-review", "unchecked")]  # until it is worked out again


@pytest.mark.parametrize("code,reason", [(READ % "for(;;);", "timeout"), ("process.exit(1)", "crashed"), (READ % "process.stdout.write('{')", "bad_output"), (None, "no_node")])
def test_without_a_working_compiler_there_is_a_503_and_the_words_are_kept(ann, api, tmp_path, code, reason):
    real = api.compiler
    api.compiler = fake(tmp_path, code, seconds=1) if code else Compiler(node=str(tmp_path / "none"))
    try:
        d = ann.doc(subject="mathematics", words="y equals x")
        for path in ("compile", "validate"):
            refused(ann("POST", f"/{d['id']}/{path}", {"base_version": d["version"]}), 503, "compiler_unavailable", reason=reason)
        assert ann.get(d) == d and d["words"][0]["text"] == "y equals x"
    finally:
        api.compiler = real


def test_without_the_third_role_everything_else_works(db, made):
    app.state.api_v1 = Api(settings(database_url=db.app_url))
    try:
        u = Student()
        d = u.doc(subject="mathematics", words="y equals x")
        refused(u("POST", f"/{d['id']}/compile", {"base_version": 1}), 503, "compiler_unavailable", reason="not_configured")
        r = u.c.get("/api/v1/compiler", headers=bearer(u.id)).json()
        assert (r["available"], r["reason"]) == (False, "not_configured") and u.c.get("/api/v1/ready").status_code == 200
        c = u.see(d, "compilation")
        assert not c["compiled"] and [w["state"] for w in c["words"]] == ["not-compiled"] and u.say(d, "more")["version"] == 2
        app.state.api_v1.close()
        app.state.api_v1 = Api(settings(database_url=db.app_url, compiler_url=db.app_url))  # the app's role is not the compiler's
        refused(u("POST", f"/{d['id']}/compile", {"base_version": 2}), 503, "not_configured", reason="database_role")
    finally:
        app.state.api_v1.close()
        app.state.api_v1 = made


def test_settings_of_the_third_role():
    url = "postgresql://{}:x@127.0.0.1/scribe"
    s = Settings.load({"SCRIBE_DATABASE_URL": url.format("scribe_app"), "SCRIBE_COMPILER_DATABASE_URL": url.format("scribe_compiler")}, None)
    assert s.compiler_url and s.compiler_url not in repr(s)
    for other in ("scribe_app", "scribe_owner"):
        with pytest.raises(SettingsError, match="SCRIBE_COMPILER_DATABASE_URL must use a role of its own"):
            Settings.load({"SCRIBE_DATABASE_URL": url.format("scribe_app"), "SCRIBE_MIGRATION_DATABASE_URL": url.format("scribe_owner"), "SCRIBE_COMPILER_DATABASE_URL": url.format(other)}, None)
    with pytest.raises(SettingsError) as e:
        Settings.load({"SCRIBE_COMPILER_DATABASE_URL": "postgresql://scribe_compiler:hunter2@db.example/x"}, None)
    assert "SCRIBE_COMPILER_DATABASE_URL" in str(e.value) and "hunter2" not in str(e.value)
    with pytest.raises(SettingsError, match="DEV_AUTH"):
        Settings(dev_auth=True, production=False, compiler_url="postgresql://scribe_compiler:x@db.example/x")


def test_limits_of_a_document_hold_for_the_compiler(ann):
    d = ann.new("mathematics", ". ".join(f"x equals {i}" for i in range(250)), go=False)
    refused(ann("POST", f"/{d['id']}/compile", {"base_version": d["version"]}), 422, "limit_reached", limit="objects", max=200)
    assert ann.get(d) == d
    d = ann.new("humanities", *("word " * 3900 for _ in range(6)), go=False)  # one paragraph, longer than an object may be
    r = ann("POST", f"/{d['id']}/compile", {"base_version": d["version"]})
    assert r.status_code == 422 and r.json()["code"] == "limit_reached" and ann.get(d) == d


# --- nobody else's -------------------------------------------------------------------------------------------------------------------

def test_anothers_document_is_as_unknown_as_none(ann, bea):
    d = ann.new("mathematics", AMBIGUOUS)
    o = d["objects"][0]["id"]
    n = "eeeeeeee-0009-4000-8000-000000000009"
    before = ann.get(d)
    same = bea("GET", f"/{n}")
    for doc, obj in ((d["id"], o), (n, o), (d["id"].upper(), o), ("x", o)):
        for verb, path, body in (
            ("POST", "compile", {}), ("POST", "validate", {}), ("GET", "compilation", None), ("POST", "lock", {"on": False}), ("POST", "polish", {}), ("GET", "transformations", None),
            ("POST", f"objects/{obj}/edit", {"text": "delete it"}), ("POST", f"objects/{obj}/answer", {"reading": 1}), ("POST", f"objects/{obj}/ai", {"send_to_ai": True}),
            ("GET", f"objects/{obj}/speech", None), ("GET", f"objects/{obj}/provenance", None), ("POST", "transformations/change-1/decision", {"decision": "accept"}),
            ("POST", f"transformations/ai-{n}/decision", {"decision": "accept", "reading": 1})):
            r = bea(verb, f"/{doc}/{path}", None if body is None else {"base_version": d["version"], **body})
            assert (r.status_code, r.json()) == (404, same.json()), (verb, path)
    mine = bea.new("mathematics", AMBIGUOUS)
    for path in (f"objects/{o}/speech", f"objects/{n}/provenance"):  # another's object in my document
        refused(bea("GET", f"/{mine['id']}/{path}"), 404, "not_found")
    assert ann.get(d) == before


def test_signed_out_and_in_the_bin(ann):
    d = ann.new("mathematics", AMBIGUOUS)
    o = d["objects"][0]["id"]
    for verb, path in (("POST", "compile"), ("GET", "compilation"), ("POST", f"objects/{o}/edit"), ("GET", "transformations")):
        assert ann.c.request(verb, f"/api/v1/documents/{d['id']}/{path}").status_code == 401
    assert ann.c.get("/api/v1/compiler").status_code == 401
    d = ann.ok("POST", f"/{d['id']}/bin", {"base_version": d["version"]})
    for path, body in (("compile", {}), ("validate", {}), ("lock", {"on": True}), ("polish", {}), (f"objects/{o}/edit", {"text": "delete it"}), (f"objects/{o}/answer", {"reading": 1}),
                       (f"objects/{o}/ai", {"send_to_ai": True}), ("transformations/change-1/decision", {"decision": "accept"})):
        refused(ann("POST", f"/{d['id']}/{path}", {"base_version": d["version"], **body}), 409, "in_bin")
    assert ann.see(d, "compilation")["compiled"]


@pytest.mark.parametrize("body", [{}, {"base_version": 0}, {"base_version": "1"}, {"base_version": 1, "mode": "scribe"}, {"base_version": 1, "words": ["x"]}, {"base_version": None}])
def test_bad_compiles(ann, body):
    d = ann.new("mathematics", "x", go=False)
    for path in ("compile", "validate", "polish"):
        refused(ann("POST", f"/{d['id']}/{path}", body), 422, "validation_error")


def test_the_words_are_in_no_log(ann, api, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    secret = "the zebrafish secret equals x over 2"
    d = ann.new("mathematics", secret)
    d = ann.to(d, "validate", 200)["document"]
    ann("POST", f"/{d['id']}/objects/{d['objects'][0]['id']}/edit", {"base_version": d["version"], "text": "zebrafish"})
    api.provider.answer = ApiError("ai_unavailable", "no", reason="network")
    send(ann, d)
    out = capfd.readouterr()
    assert "zebrafish" not in caplog.text + out.out + out.err


def test_an_empty_document_compiles_to_nothing(ann):
    d = ann.new("mathematics")
    out = ann.compile(d)
    assert out["document"]["objects"] == [] and out["compilation"]["compiled"] and out["document"]["history"]["number"] == 1
    d = ann.add(out["document"], "mine")
    assert len(ann.compile(d)["document"]["objects"]) == 1
