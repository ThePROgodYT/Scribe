"""A throwaway or development PostgreSQL on this machine, from the binaries in the pixeltable-pgserver wheel.

Only the bundled executables are used; that package's own server code is never imported. The server listens on
127.0.0.1 only, with scram passwords. Not for production.

    python -m devtools.localpg          a development database in backend/.scribe/pg, until Ctrl+C

PostgreSQL 16, or 18 with SCRIBE_LOCAL_PG=18.
"""
from __future__ import annotations

import importlib.util
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

PACKAGE = "pixeltable_pgserver"
DIRS = {"16": "pginstall", "18": "pginstall18"}
DEFAULT = "16"  # Windows Smart App Control may block the unsigned executables of 18
BACKEND = Path(__file__).resolve().parent.parent


def _exe(name: str) -> str:
    return name + (".exe" if os.name == "nt" else "")


def find_bin(major: str) -> Path | None:
    """The bin directory of this PostgreSQL major version, or None when it is not installed."""
    override = os.environ.get(f"SCRIBE_TEST_PG{major}_BIN")
    if override:
        return Path(override) if (Path(override) / _exe("initdb")).exists() else None
    spec = importlib.util.find_spec(PACKAGE)  # finds it without running it
    for where in (spec.submodule_search_locations or []) if spec else []:
        path = Path(where) / DIRS[major] / "bin"
        if (path / _exe("initdb")).exists():
            return path
    return None


def _env() -> dict[str, str]:
    # nothing in the environment may point these tools at another server
    return {k: v for k, v in os.environ.items() if not k.upper().startswith("PG")}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Cluster:
    def __init__(self, bin_dir: Path, data: Path, password: str, port: int | None = None, superuser: str = "postgres"):
        self.bin, self.data, self.password, self.port, self.superuser = bin_dir, data, password, port, superuser
        self.running = False

    def _run(self, exe: str, *args: str) -> None:
        # No pipes: on Windows the server would inherit them and the call would never return.
        with tempfile.TemporaryFile() as err:
            done = subprocess.run([str(self.bin / _exe(exe)), *args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=err, env=_env(), timeout=120)
            if done.returncode:
                err.seek(0)
                raise RuntimeError(f"{exe} failed: {err.read().decode('utf-8', 'replace')[:500]}")

    def init(self, *extra: str) -> None:
        fd, pw = tempfile.mkstemp()
        try:
            with os.fdopen(fd, "w", encoding="ascii") as f:
                f.write(self.password)
            self._run("initdb", "-D", str(self.data), "-U", self.superuser, "-A", "scram-sha-256", f"--pwfile={pw}",
                      "--encoding=UTF8", "--locale=C", *extra)
        finally:
            os.unlink(pw)

    def start(self, options: str = "", tries: int = 3) -> None:
        sockets = "" if os.name == "nt" else "-c unix_socket_directories=''"
        for left in range(tries - 1, -1, -1):
            port = self.port or free_port()
            try:
                self._run("pg_ctl", "start", "-w", "-D", str(self.data), "-l", str(self.data.parent / "postgres.log"),
                          "-o", f"-p {port} -c listen_addresses=127.0.0.1 {sockets} {options}")
            except RuntimeError:
                if not left or self.port:
                    raise
            else:
                self.port, self.running = port, True
                return

    def stop(self, mode: str = "fast") -> None:
        if self.running:
            self.running = False
            self._run("pg_ctl", "stop", "-w", "-m", mode, "-D", str(self.data))

    def url(self, db: str = "postgres", user: str | None = None, password: str | None = None) -> str:
        return f"postgresql://{user or self.superuser}:{password or self.password}@127.0.0.1:{self.port}/{db}"


def temporary(major: str, superuser: str = "postgres") -> Cluster:
    bin_dir = find_bin(major)
    if not bin_dir:
        raise RuntimeError(f"PostgreSQL {major} is not installed")
    root = Path(tempfile.mkdtemp(prefix=f"scribe-pg{major}-"))
    c = Cluster(bin_dir, root / "data", secrets.token_hex(16), superuser=superuser)
    try:
        c.init("--no-sync")
        c.start("-c fsync=off -c max_connections=100")
    except BaseException:
        shutil.rmtree(root, ignore_errors=True)
        raise
    return c


def discard(c: Cluster) -> None:
    c.stop("immediate")
    for _ in range(20):  # Windows releases the files a moment after the server has gone
        shutil.rmtree(c.data.parent, ignore_errors=True)
        if not c.data.parent.exists():
            return
        time.sleep(0.25)


def wrong_major(data: Path, major: str) -> str | None:
    """Why this data directory must not be used, or None. It is never changed or deleted."""
    try:
        found = (data / "PG_VERSION").read_text(encoding="ascii").strip()
    except FileNotFoundError:
        return None
    if found == major:
        return None
    return (f"{data} was made by PostgreSQL {found}, and this is {major}. Nothing was touched. Either set SCRIBE_LOCAL_PG={found}, or move that "
            "directory away yourself (a new, empty database is then made).")


def env_help(env: Path, saved: Path, port: int) -> str:
    """What to add to a backend/.env that is already there. Names and places, no password; the file is not read."""
    return f"""{env} exists and was left alone, unread. To use this database it needs these five lines (and no others of the same name):
  SCRIBE_DATABASE_URL=postgresql://scribe_app:PASSWORD@127.0.0.1:{port}/scribe
  SCRIBE_MIGRATION_DATABASE_URL=postgresql://scribe_owner:PASSWORD@127.0.0.1:{port}/scribe
  SCRIBE_COMPILER_DATABASE_URL=postgresql://scribe_compiler:PASSWORD@127.0.0.1:{port}/scribe
  SCRIBE_ERASER_DATABASE_URL=postgresql://scribe_eraser:PASSWORD@127.0.0.1:{port}/scribe
  SCRIBE_EXAM_DATABASE_URL=postgresql://scribe_exam:PASSWORD@127.0.0.1:{port}/scribe
The passwords are in {saved}: the second line is scribe_owner's, the third scribe_app's. scribe_compiler's is in {saved.with_name("compiler-password")}, scribe_eraser's in {saved.with_name("eraser-password")}, scribe_exam's in {saved.with_name("exam-password")}.
For the development sign-in (anyone can sign in as anyone) also
  SCRIBE_ENV=development
  SCRIBE_DEV_AUTH=1
and then without SUPABASE_URL, SCRIBE_JWKS_URL and SCRIBE_JWT_SECRET: beside a real sign-in service it is refused."""


def main() -> int:
    from app.api_v1 import bootstrap, migrate
    major = os.environ.get("SCRIBE_LOCAL_PG", "").strip() or DEFAULT
    if major not in DIRS:
        print("SCRIBE_LOCAL_PG must be 16 or 18.")
        return 1
    bin_dir = find_bin(major)
    if not bin_dir:
        print(f"PostgreSQL {major} is not installed here: pip install -r requirements.txt")
        return 1
    if problem := wrong_major(BACKEND / ".scribe" / "pg" / "data", major):
        print(problem)
        return 1
    home = BACKEND / ".scribe" / "pg"  # git-ignored
    home.mkdir(parents=True, exist_ok=True)
    saved = home / "passwords"
    if not saved.exists():
        saved.write_text("\n".join(secrets.token_hex(16) for _ in range(3)), encoding="ascii")
    admin, owner, app = saved.read_text(encoding="ascii").split()
    later = []
    for name in ("compiler-password", "eraser-password", "exam-password"):  # made later than the others, so in files of their own
        if not (home / name).exists():
            (home / name).write_text(secrets.token_hex(16), encoding="ascii")
        later.append((home / name).read_text(encoding="ascii").strip())
    compiler, eraser, exam = later
    c = Cluster(bin_dir, home / "data", admin, int(os.environ.get("SCRIBE_LOCAL_PG_PORT", "54330")))
    if not (c.data / "PG_VERSION").exists():
        c.init()
    c.start()
    try:
        app_url, owner_url = c.url("scribe", "scribe_app", app), c.url("scribe", "scribe_owner", owner)
        compiler_url = c.url("scribe", "scribe_compiler", compiler)
        eraser_url = c.url("scribe", "scribe_eraser", eraser)
        exam_url = c.url("scribe", "scribe_exam", exam)
        bootstrap.bootstrap(c.url(), owner_url, app_url, compiler_url, eraser_url, exam_url)
        migrate.upgrade(owner_url)
        env = BACKEND / ".env"
        if env.exists():
            print(env_help(env, saved, c.port))
        else:
            env.write_text(f"SCRIBE_DATABASE_URL={app_url}\nSCRIBE_MIGRATION_DATABASE_URL={owner_url}\nSCRIBE_COMPILER_DATABASE_URL={compiler_url}\nSCRIBE_ERASER_DATABASE_URL={eraser_url}\n"
                           f"SCRIBE_EXAM_DATABASE_URL={exam_url}\n"
                           "# Development sign-in (anyone can sign in as anyone). Remove the # on both lines to turn it on.\n"
                           "# SCRIBE_ENV=development\n# SCRIBE_DEV_AUTH=1\n", encoding="utf-8")
            print(f"Wrote {env} (git-ignored).")
        print(f"PostgreSQL {major} on 127.0.0.1:{c.port}, database scribe. Ctrl+C stops it.", flush=True)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            pass
    finally:
        try:
            c.stop()
        except RuntimeError:  # Ctrl+C reached the server too, and it has stopped
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
