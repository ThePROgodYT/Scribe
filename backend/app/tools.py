"""Subprocess helpers for pandoc and typst, always with a time limit and a scrubbed environment."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import pypandoc

from .config import LIMITS
from .errors import ProblemError

_ENV_KEEP = ("PATH", "SYSTEMROOT", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE",
             "LOCALAPPDATA", "XDG_DATA_HOME", "XDG_CACHE_HOME", "FONTCONFIG_PATH", "FONTCONFIG_FILE")


def clean_env() -> dict[str, str]:
    env = {k: os.environ[k] for k in _ENV_KEEP if k in os.environ}
    env["LANG"] = "C.UTF-8"
    return env


def pandoc_path() -> str:
    return pypandoc.get_pandoc_path()


def timeout_problem(what: str, seconds: float) -> ProblemError:
    # checker_timeout is reserved for the verification checkers, so exports get their own code.
    return ProblemError(504, "export_timeout", "Export timed out",
                        f"{what} did not finish within {seconds:g} seconds.")


def run(cmd: list[str], *, cwd: Path, timeout: float, what: str, stdin: bytes | None = None
        ) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(cmd, cwd=cwd, input=stdin, capture_output=True, timeout=timeout,
                              env=clean_env(), stdin=None if stdin is not None else subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise timeout_problem(what, timeout) from None
    except OSError:
        raise ProblemError(503, "export_unavailable", "Export tool unavailable",
                           f"{what} could not be started.") from None


@lru_cache(maxsize=1)
def pandoc_info() -> tuple[str, list[int]]:
    """(version string, pandoc-api-version) from the bundled pandoc."""
    exe = pandoc_path()
    ver = subprocess.run([exe, "--version"], capture_output=True, timeout=10, env=clean_env(),
                         stdin=subprocess.DEVNULL, check=True).stdout.decode("utf-8", "replace")
    version = ver.splitlines()[0].replace("pandoc", "").strip()
    out = subprocess.run([exe, "-f", "markdown", "-t", "json"], input=b"", capture_output=True,
                         timeout=10, env=clean_env(), check=True).stdout
    return version, list(json.loads(out)["pandoc-api-version"])


@lru_cache(maxsize=1)
def typst_info() -> dict[str, str | None]:
    import importlib.metadata as md
    compiler = None
    try:
        import typst
        compiler = str(typst.query(b'#metadata(str(sys.version)) <v>', "<v>", field="value"))
        compiler = " ".join(compiler.split()).strip("[]'\" ")
    except Exception:  # best effort only
        compiler = None
    return {"python_package": md.version("typst"), "compiler": compiler}


def run_typst(root: Path, source: str, inputs: dict[str, str], timeout: float | None = None) -> bytes:
    """Compile in a child process so a runaway compile can be killed. Root contains only our files."""
    timeout = timeout or LIMITS.typst_timeout
    (root / "main.typ").write_text(source, encoding="utf-8")
    (root / "inputs.json").write_text(json.dumps(inputs, ensure_ascii=False), encoding="utf-8")
    out = root / "out.pdf"
    r = run([sys.executable, "-I", str(Path(__file__).with_name("typst_worker.py")), str(root), "main.typ", "out.pdf"],
            cwd=Path(__file__).resolve().parent.parent, timeout=timeout, what="PDF typesetting")
    if r.returncode != 0 or not out.exists():
        msg = r.stderr.decode("utf-8", "replace").strip().splitlines()
        raise ProblemError(500, "export_failed", "PDF typesetting failed",
                           (msg[0] if msg else "typst failed")[:300])
    return out.read_bytes()
