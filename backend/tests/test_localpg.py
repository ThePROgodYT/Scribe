"""The local engine: PostgreSQL 16 unless 18 is asked for, and no quiet skip of what was asked for."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import psycopg
import pytest

from devtools import localpg

BACKEND = Path(__file__).resolve().parents[1]


def run(*args: str, **env: str) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if not k.startswith(("SCRIBE_", "PYTEST"))}
    return subprocess.run([sys.executable, "-m", *args], cwd=BACKEND, env={**clean, "SCRIBE_ENV_FILE": "", **env}, capture_output=True, text=True, timeout=300)


def test_a_run_says_that_18_was_not_tested():
    for quiet in ([], ["-q"], ["-qq"]):
        r = run("pytest", *quiet, "-p", "no:cacheprovider", "tests/test_math_spacing.py")
        assert r.returncode == 0 and "PostgreSQL 18 was NOT tested" in r.stdout and "Supabase were NOT tested" in r.stdout, r.stdout + r.stderr


def test_18_is_not_collected_unless_asked_for():
    names = run("pytest", "--collect-only", "-q", "tests/test_api_v1_migrations.py").stdout
    assert "pg16" in names and "pg18" not in names
    for off in ("", "0"):
        assert "pg18" not in run("pytest", "--collect-only", "-q", "tests/test_api_v1_migrations.py", SCRIBE_TEST_PG18=off).stdout
    asked = run("pytest", "--collect-only", "-q", "tests/test_api_v1_migrations.py", SCRIBE_TEST_PG18="1").stdout
    assert "pg16" in asked and "pg18" in asked and "PostgreSQL 18 was NOT tested" not in asked


@pytest.mark.parametrize("blocked", ["missing", "not a program"])
def test_18_asked_for_and_not_usable_is_an_error_never_a_skip(tmp_path, blocked):
    if blocked == "not a program":
        (tmp_path / ("initdb.exe" if os.name == "nt" else "initdb")).write_bytes(b"nothing")
    r = run("pytest", "-q", "-p", "no:cacheprovider", "tests/test_api_v1_migrations.py::test_the_version_table_is_not_in_public", "-k", "pg18",
            SCRIBE_TEST_PG18="1", SCRIBE_TEST_PG18_BIN=str(tmp_path))
    assert r.returncode == 1 and "1 error" in r.stdout and "skipped" not in r.stdout, r.stdout[-2000:]


def test_the_default_is_16():
    assert localpg.DEFAULT == "16"


@pytest.mark.parametrize("asked,found", [("16", "18"), ("18", "16"), ("16", "15")])
def test_a_data_directory_of_another_version_is_refused_and_left_alone(tmp_path, asked, found, monkeypatch, capsys):
    data = tmp_path / ".scribe" / "pg" / "data"
    data.mkdir(parents=True)
    (data / "PG_VERSION").write_text(found + "\n", encoding="ascii")
    (data / "precious").write_text("x", encoding="ascii")
    monkeypatch.setattr(localpg, "BACKEND", tmp_path)
    monkeypatch.setattr(localpg, "find_bin", lambda _: tmp_path)
    monkeypatch.setattr(localpg.Cluster, "_run", lambda *_: pytest.fail("nothing may be started"))
    monkeypatch.setenv("SCRIBE_LOCAL_PG", asked)
    before = sorted(str(p) for p in tmp_path.rglob("*"))
    assert localpg.main() == 1
    out = capsys.readouterr().out
    assert f"PostgreSQL {found}" in out and "Nothing was touched" in out and f"SCRIBE_LOCAL_PG={found}" in out
    assert sorted(str(p) for p in tmp_path.rglob("*")) == before
    assert localpg.wrong_major(data, found) is None and localpg.wrong_major(tmp_path / "none", asked) is None


def test_an_unknown_version_is_refused(monkeypatch, capsys):
    monkeypatch.setenv("SCRIBE_LOCAL_PG", "17")
    assert localpg.main() == 1 and "16 or 18" in capsys.readouterr().out


@pytest.mark.parametrize("env_exists", [True, False])
def test_the_development_database_starts_and_says_what_to_add(tmp_path, monkeypatch, capsys, env_exists):
    if not localpg.find_bin("16"):
        pytest.skip("PostgreSQL 16 is not installed")
    monkeypatch.delenv("SCRIBE_LOCAL_PG", raising=False)
    monkeypatch.setenv("SCRIBE_LOCAL_PG_PORT", str(localpg.free_port()))
    monkeypatch.setattr(localpg, "BACKEND", tmp_path)
    env = tmp_path / ".env"
    if env_exists:
        env.write_bytes(b"SUPABASE_URL=https://secret-ref.example\n")
        os.chmod(env, 0o000 if os.name != "nt" else 0o444)
    seen, sleep = {}, localpg.time.sleep

    def stop(seconds):  # where the program would wait for Ctrl+C
        if seconds != 3600:
            return sleep(seconds)
        admin, owner, app = (tmp_path / ".scribe" / "pg" / "passwords").read_text(encoding="ascii").split()
        seen["passwords"] = [admin, owner, app]
        port = os.environ["SCRIBE_LOCAL_PG_PORT"]
        with psycopg.connect(f"postgresql://scribe_app:{app}@127.0.0.1:{port}/scribe") as c:
            seen["version"] = c.execute("show server_version_num").fetchone()[0][:2]
        with psycopg.connect(f"postgresql://scribe_owner:{owner}@127.0.0.1:{port}/scribe"):
            pass
        raise KeyboardInterrupt
    monkeypatch.setattr(localpg.time, "sleep", stop)
    assert localpg.main() == 0
    out = capsys.readouterr().out
    assert seen["version"] == "16" and "PostgreSQL 16 on 127.0.0.1" in out
    assert not any(p in out for p in seen["passwords"]) and "secret-ref" not in out
    os.chmod(env, 0o644)
    if env_exists:
        assert env.read_bytes() == b"SUPABASE_URL=https://secret-ref.example\n"
        port = os.environ["SCRIBE_LOCAL_PG_PORT"]
        for line in (f"SCRIBE_DATABASE_URL=postgresql://scribe_app:PASSWORD@127.0.0.1:{port}/scribe", "SCRIBE_DEV_AUTH=1", "SCRIBE_ENV=development",
                     f"SCRIBE_MIGRATION_DATABASE_URL=postgresql://scribe_owner:PASSWORD@127.0.0.1:{port}/scribe", "without SUPABASE_URL"):
            assert line in out, out
    else:
        assert seen["passwords"][2] in env.read_text(encoding="utf-8")
