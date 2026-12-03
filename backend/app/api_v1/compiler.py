"""The compiler worker: the TypeScript engine (backend/compiler) in a Node process of its own for every request. The document renderers
run the same way, from a bundle of their own.

A process answers one request and ends, so no student's words meet another's. It gets its request on standard input (never in its
arguments), and is killed when it takes too long, answers too much, or uses too much memory. What it answered is read as data and
checked (compiled.py). Nothing it says on standard error is kept. When it cannot answer there is an error, and never a result.
"""
from __future__ import annotations

import ctypes
import hashlib
import json
import logging
import os
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

from .errors import ApiError

log = logging.getLogger("scribe.api_v1")

HOME = Path(__file__).resolve().parents[2] / "compiler"
SUBJECTS = ("mathematics", "physics", "computer-science", "music", "humanities")  # the ones it has a reader for


def _tuned(name: str, default: float, low: float, high: float) -> float:
    """A setting of the host, within bounds; anything else is the default. For a small machine (Render's free plan: 0.1 CPU) a run
    takes longer, and two at once take longer still: SCRIBE_COMPILER_SECONDS=18, SCRIBE_COMPILER_WORKERS=1, SCRIBE_COMPILER_WAIT=6
    keep a call inside the site's 30 s for a compile."""
    try:
        v = float(os.environ.get(name, ""))
    except ValueError:
        return default
    return v if low <= v <= high else default


SECONDS = _tuned("SCRIBE_COMPILER_SECONDS", 10.0, 1.0, 25.0)
WAIT = _tuned("SCRIBE_COMPILER_WAIT", 5.0, 0.5, 20.0)
WORKERS = int(_tuned("SCRIBE_COMPILER_WORKERS", 2, 1, 2))
MAX_INPUT, MAX_OUTPUT = 2 * 1024 * 1024, 6 * 1024 * 1024
HEAP_MB, PROCESS_MB = 192, 768
# --permission closes the file system (but the bundle), child processes, workers, native addons, WASI and the inspector. In Node 24 it
# does not close the network: entry.ts removes the ways to it, and the bundle imports nothing. No code can be made from a string.
FLAGS = ("--permission", "--disallow-code-generation-from-strings", "--no-addons", "--disable-proto=delete", "--no-warnings",
         f"--max-old-space-size={HEAP_MB}")


def _posix_limits() -> None:
    """On Linux and macOS, in the child before Node starts: its writable memory, heap or not (a Buffer is outside the heap), is
    capped like the job object caps the whole process on Windows. Over it, an allocation fails and the worker dies: "crashed"."""
    import resource
    cap = PROCESS_MB * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_DATA, (cap, cap))


def unavailable(reason: str) -> ApiError:
    return ApiError("compiler_unavailable", "SCRIBE could not work on the words just now. They are kept exactly as given, and nothing was changed.",
                    reason=reason)


class Compiler:
    def __init__(self, node: str | None = None, home: Path = HOME, seconds: float = SECONDS, wait: float = WAIT, workers: int = WORKERS,
                 max_output: int = MAX_OUTPUT, max_input: int = MAX_INPUT, bundle: str = "compiler"):
        self._node = node or os.environ.get("SCRIBE_NODE") or shutil.which("node")
        self._bundle, self.seconds, self.wait, self._max, self._max_in = home / f"{bundle}.generated.mjs", seconds, wait, max_output, max_input
        self._slots = threading.BoundedSemaphore(workers)
        self._live: set[subprocess.Popen] = set()
        self._closed = False
        self.engine, self._problem = "", None
        try:
            names = ("source_hash", "bundle_sha256") if bundle == "compiler" else (f"{bundle}_source_hash", f"{bundle}_sha256")
            manifest = json.loads((home / "manifest.json").read_text(encoding="utf-8"))
            if hashlib.sha256(self._bundle.read_bytes().replace(b"\r\n", b"\n")).hexdigest() != manifest[names[1]]:
                raise ValueError
            self.engine = str(manifest[names[0]])
        except (OSError, ValueError, KeyError, TypeError):
            self._problem = "bundle"
        if not self._node or not Path(self._node).is_file():
            self._problem = "no_node"

    def problem(self) -> str | None:
        return "stopped" if self._closed else self._problem

    def close(self) -> None:
        self._closed = True
        for p in list(self._live):
            p.kill()

    def run(self, request: dict[str, Any]) -> Any:
        """The result, or an ApiError. `request` is JSON; nothing of it is logged."""
        if reason := self.problem():
            raise unavailable(reason)
        data = json.dumps(request, ensure_ascii=True).encode("ascii")
        if len(data) > self._max_in:
            raise ApiError("limit_reached", "There are more words here than can be worked on at once. They are kept.", limit="compiler_input", max=self._max_in)
        if not self._slots.acquire(timeout=self.wait):
            raise ApiError("busy", "Other documents are being worked on; retry shortly.")
        try:
            out = self._ask(data)
        finally:
            self._slots.release()
        try:
            answer = json.loads(out)
            if answer["engine"] != self.engine:
                raise ValueError
            return answer["result"]
        except (ValueError, KeyError, TypeError, RecursionError):
            log.warning("compiler worker: bad output")
            raise unavailable("bad_output") from None

    def _ask(self, data: bytes) -> bytes:
        env = {k: os.environ[k] for k in ("SYSTEMROOT", "SystemRoot") if k in os.environ}  # Windows needs it to start a program
        try:
            p = subprocess.Popen([self._node, *FLAGS, str(self._bundle)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                 env=env, cwd=self._bundle.parent, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                                 preexec_fn=_posix_limits if os.name == "posix" else None)
        except OSError:
            raise unavailable("no_node") from None
        self._live.add(p)
        got: list[bytes] = []
        full = threading.Event()

        def write() -> None:
            try:
                p.stdin.write(data)
                p.stdin.close()
            except OSError:
                pass

        def read() -> None:
            size = 0
            while chunk := p.stdout.read1(65536):
                size += len(chunk)
                if size > self._max:
                    full.set()
                    p.kill()
                    return
                got.append(chunk)

        writer, reader = (threading.Thread(target=f, daemon=True) for f in (write, read))
        job = None
        try:
            job = _confine(p)  # before it has any words
            writer.start()
            reader.start()
            try:
                code = p.wait(self.seconds)
            except subprocess.TimeoutExpired:
                log.warning("compiler worker: timeout")
                raise unavailable("timeout") from None
            reader.join(5)
            if full.is_set() or reader.is_alive():
                log.warning("compiler worker: too much output")
                raise unavailable("too_much_output")
            if code != 0:
                log.warning("compiler worker: ended with %s", code)
                raise unavailable("stopped" if self._closed else "crashed")
            return b"".join(got)
        finally:
            p.kill()  # every wait here has an end: a request never hangs on its worker
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                log.warning("compiler worker: did not end")
            for t, pipe in ((writer, p.stdin), (reader, p.stdout)):
                if t.ident:
                    t.join(5)
                if not t.is_alive():  # closing a pipe that a thread is using could wait for it
                    try:
                        pipe.close()
                    except OSError:
                        pass
            self._live.discard(p)
            if job:
                ctypes.WinDLL("kernel32").CloseHandle(ctypes.c_void_p(job))


def _confine(p: subprocess.Popen) -> int | None:
    """Windows: a job that limits memory, allows no second process, and takes the worker with it when it closes. Elsewhere there is only
    the heap limit of the flags."""
    if os.name != "nt":
        return None
    from ctypes import wintypes

    class Basic(ctypes.Structure):
        _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("LimitFlags", wintypes.DWORD), ("c", ctypes.c_size_t), ("d", ctypes.c_size_t),
                    ("ActiveProcessLimit", wintypes.DWORD), ("e", ctypes.c_size_t), ("f", wintypes.DWORD), ("g", wintypes.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("Basic", Basic), ("io", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                    ("h", ctypes.c_size_t), ("i", ctypes.c_size_t)]

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = wintypes.HANDLE
    k.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    info = Extended()
    info.Basic.LimitFlags = 0x100 | 0x8 | 0x2000  # memory of a process, number of processes, killed when the job closes
    info.Basic.ActiveProcessLimit = 1
    info.ProcessMemoryLimit = PROCESS_MB * 1024 * 1024
    job = k.CreateJobObjectW(None, None)
    if job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)) and k.AssignProcessToJobObject(job, int(p._handle)):
        return job
    if job:
        k.CloseHandle.argtypes = [wintypes.HANDLE]
        k.CloseHandle(job)
    raise unavailable("limits")  # without them it does not run
