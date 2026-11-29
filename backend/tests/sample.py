"""Shared sample documents for tests and manual runs."""
from __future__ import annotations

import base64
import struct
import zlib


def make_png(w: int = 4, h: int = 3) -> bytes:
    def chunk(t: bytes, d: bytes) -> bytes:
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + b"\xff\x80\x00" * w for _ in range(h))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


PNG_B64 = base64.b64encode(make_png()).decode()


def T(s: str) -> dict:
    return {"t": "text", "s": s}


# Text that is hostile in at least one of TeX, Typst, XML, HTML or Markdown.
NASTY = [
    r"Cost is $5 and $10 total, 100% sure & <b>tags</b>",
    r"\input{/etc/passwd} and \write18{ls} \usepackage{x}",
    r"<script>alert(1)</script> &amp; &lt;",
    r'#read("/etc/passwd") #include "x.typ" #import "y.typ": * #eval("1")',
    r"backticks `code` and ```fence``` here",
    r"pipes a|b|c and | leading",
    "quotes \"double\" 'single' it's “smart”",
    "ellipsis ... dashes -- --- and -? soft a~b tilde",
    "* star _under_ [brackets] (parens) {braces} ^caret ~ \\ backslash",
    "@mention <label> //comment /* block */ = heading",
    "தமிழ் க்ஷ ஸ்ரீ",
    "हिन्दी क्ष त्र",
]

MATH_OK = [
    r"x^2 + y^2 = z^2",
    r"\frac{-b \pm \sqrt{b^2 - 4ac}}{2a}",
    r"\int_0^1 x e^x \, dx = 1",
    r"\sum_{i=1}^{n} i = \frac{n(n+1)}{2}",
    r"\theta + \mu \cos\theta",
]
