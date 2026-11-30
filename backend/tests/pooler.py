"""A stand-in for a TLS connection pooler, for the tests: role.ref user names, session or transaction mode. It is NOT Supavisor.

A session (or, in transaction mode, a transaction) gets a server connection. One that was used before is handed on as it
is, without a reset unless asked for, which is the worse of what a pooler may do. Only a new server connection is
authenticated (by the server itself); the hand-over trusts the client, because this is a test.
"""
from __future__ import annotations

import datetime
import ipaddress
import socket
import ssl
import struct
import threading
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

REF = "simulatedref"
SSL_REQUEST, GSS_REQUEST, CANCEL = 80877103, 80877104, 80877102


def make_ca(where: Path, name: str = "ca") -> tuple[Path, ec.EllipticCurvePrivateKey, x509.Certificate]:
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, f"SCRIBE test {name}")])
    cert = _cert(subject, subject, key.public_key(), key, ca=True)
    path = where / f"{name}.crt"
    path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return path, key, cert


def _cert(subject, issuer, public, key, ca: bool, names=()) -> x509.Certificate:
    now = datetime.datetime.now(datetime.UTC)
    b = (x509.CertificateBuilder().subject_name(subject).issuer_name(issuer).public_key(public).serial_number(x509.random_serial_number())
         .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True))
    if names:
        b = b.add_extension(x509.SubjectAlternativeName(list(names)), critical=False)
    return b.sign(key, hashes.SHA256())


def server_context(where: Path, ca_key, ca_cert) -> ssl.SSLContext:
    """A certificate for the name localhost only: 127.0.0.1 does not match it."""
    key = ec.generate_private_key(ec.SECP256R1())
    cert = _cert(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")]), ca_cert.subject, key.public_key(), ca_key, False, [x509.DNSName("localhost")])
    f = where / "server.pem"
    f.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
                  + cert.public_bytes(serialization.Encoding.PEM))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(f)
    return ctx


class _Closed(Exception):
    pass


def _read(s: socket.socket, n: int) -> bytes:
    out = b""
    while len(out) < n:
        try:
            part = s.recv(n - len(out))
        except OSError:
            raise _Closed from None
        if not part:
            raise _Closed
        out += part
    return out


def _message(s: socket.socket) -> tuple[bytes, bytes]:
    """(type, the whole message)"""
    head = _read(s, 5)
    return head[:1], head + _read(s, struct.unpack("!I", head[1:])[0] - 4)


class _Server:
    """A connection to PostgreSQL, and what it said when it was ready."""

    def __init__(self, sock: socket.socket, greeting: bytes):
        self.sock, self.greeting, self.status = sock, greeting, b"I"


class Pooler:
    def __init__(self, port: int, mode: str = "session", tls: ssl.SSLContext | None = None, reset: bool = False):
        self._port, self._mode, self._tls, self._reset = port, mode, tls, reset
        self._idle: dict[tuple[str, str], list[_Server]] = {}
        self._lock = threading.Condition()
        self._open: list[socket.socket] = []
        self.reused = 0
        self._listen = socket.socket()
        self._listen.bind(("127.0.0.1", 0))
        self._listen.listen(64)
        self.port = self._listen.getsockname()[1]
        threading.Thread(target=self._accept, daemon=True).start()

    def url(self, role: str, password: str, db: str, query: str = "", host: str = "127.0.0.1") -> str:
        if host == "localhost":  # for the name in the certificate; psycopg on Windows may wait long for [::1], where nobody listens
            query += ("&" if query else "?") + "hostaddr=127.0.0.1"
        return f"postgresql://{role}.{REF}:{password}@{host}:{self.port}/{db}{query}"

    def close(self) -> None:
        for s in (self._listen, *self._open):
            try:
                s.close()
            except OSError:
                pass

    def _accept(self) -> None:
        while True:
            try:
                s, _ = self._listen.accept()
            except OSError:
                return
            s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            threading.Thread(target=self._client, args=(s,), daemon=True).start()

    def _client(self, s: socket.socket) -> None:
        held: list[_Server] = []
        key = ("", "")
        try:
            s, params = self._startup(s)
            self._open.append(s)
            role, dot, ref = params["user"].partition(".")
            if not dot or ref != REF:
                error = b"SFATAL\0VFATAL\0CXX000\0MTenant or user not found\0\0"
                s.sendall(b"E" + struct.pack("!I", len(error) + 4) + error)
                return
            key = (role, params["database"])
            server = self._take(key)
            if server:
                s.sendall(server.greeting)
            else:
                server = self._login(s, {**params, "user": role})
            held.append(server)
            self._release(key, held)
            self._serve(s, key, held)
        except (_Closed, OSError, ssl.SSLError):
            pass
        finally:
            self._end(key, held)
            s.close()

    def _startup(self, s: socket.socket) -> tuple[socket.socket, dict[str, str]]:
        while True:
            n, code = struct.unpack("!II", _read(s, 8))
            rest = _read(s, n - 8)
            if code == SSL_REQUEST and self._tls:
                s.sendall(b"S")
                s = self._tls.wrap_socket(s, server_side=True)
            elif code in (SSL_REQUEST, GSS_REQUEST):
                s.sendall(b"N")
            elif code == CANCEL:
                raise _Closed
            else:
                if self._tls and not isinstance(s, ssl.SSLSocket):
                    raise _Closed
                words = rest.decode().split("\0")
                return s, dict(zip(words[::2], words[1::2], strict=False))

    def _login(self, s: socket.socket, params: dict[str, str]) -> _Server:
        b = socket.create_connection(("127.0.0.1", self._port))
        b.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self._open.append(b)
        body = struct.pack("!I", 196608) + b"".join(f"{k}\0{v}\0".encode() for k, v in params.items() if k) + b"\0"
        b.sendall(struct.pack("!I", len(body) + 4) + body)
        greeting = b""
        while True:
            kind, m = _message(b)
            s.sendall(m)
            if kind == b"E":
                raise _Closed
            if kind == b"R":
                what = struct.unpack("!I", m[5:9])[0]
                if what == 0:
                    greeting = m
                elif what != 12:
                    b.sendall(_message(s)[1])
                continue
            greeting += m
            if kind == b"Z":
                return _Server(b, greeting)

    def _take(self, key) -> _Server | None:
        with self._lock:
            idle = self._idle.get(key)
            if idle:
                self.reused += 1
                return idle.pop()
        return None

    def _put(self, key, server: _Server) -> None:
        with self._lock:
            self._idle.setdefault(key, []).append(server)
            self._lock.notify_all()

    def _release(self, key, held: list[_Server]) -> None:
        if self._mode == "transaction" and held and held[0].status == b"I":
            self._put(key, held.pop())

    def _acquire(self, key, held: list[_Server]) -> _Server:
        if not held:
            with self._lock:
                if not self._lock.wait_for(lambda: self._idle.get(key), 20):
                    raise _Closed
                self.reused += 1
                held.append(self._idle[key].pop())
        return held[0]

    def _serve(self, s: socket.socket, key, held: list[_Server]) -> None:
        while True:
            kind, m = _message(s)
            if kind == b"X":
                return
            server = self._acquire(key, held)
            server.sock.sendall(m)
            if kind in b"QS":
                self._answer(s, server)
                self._release(key, held)

    def _answer(self, s: socket.socket, server: _Server) -> None:
        server.status = b"?"
        while True:
            kind, m = _message(server.sock)
            s.sendall(m)
            if kind == b"Z":
                server.status = m[5:6]
                return

    def _end(self, key, held: list[_Server]) -> None:
        for server in held:
            try:
                if server.status == b"I":
                    if self._reset:
                        q = b"discard all\0"
                        server.sock.sendall(b"Q" + struct.pack("!I", len(q) + 4) + q)
                        while _message(server.sock)[0] != b"Z":
                            pass
                    self._put(key, server)
                else:
                    server.sock.close()
            except (_Closed, OSError):
                pass
