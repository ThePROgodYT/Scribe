"""PNG validation. We never decode pixel data; we check structure and declared dimensions only."""
from __future__ import annotations

import base64
import binascii
import struct
import zlib
from dataclasses import dataclass

from .config import LIMITS
from .errors import ProblemError

_SIG = b"\x89PNG\r\n\x1a\n"
_IEND = b"\x00\x00\x00\x00IEND\xaeB\x60\x82"


@dataclass
class Png:
    data: bytes
    width: int
    height: int


def _bad(where: str, why: str, code: str = "invalid_image", status: int = 422) -> ProblemError:
    return ProblemError(status, code, "Image rejected", f"{where}: {why}")


def decode_png(b64: str, where: str) -> Png:
    if len(b64) > LIMITS.max_image_bytes * 4 // 3 + 8:
        raise _bad(where, f"image is larger than {LIMITS.max_image_bytes} bytes", "payload_too_large", 413)
    try:
        # validate=True: no stray characters, so nothing can be smuggled around the base64 payload.
        data = base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise _bad(where, "png_base64 is not valid base64 (send raw base64, not a data: URL)")
    if len(data) > LIMITS.max_image_bytes:
        raise _bad(where, f"image is larger than {LIMITS.max_image_bytes} bytes", "payload_too_large", 413)
    if len(data) < 33 or data[:8] != _SIG:
        raise _bad(where, "data is not a PNG (bad signature)")
    length, ctype = struct.unpack(">I4s", data[8:16])
    if ctype != b"IHDR" or length != 13:
        raise _bad(where, "PNG is malformed (IHDR missing)")
    ihdr = data[16:29]
    (crc,) = struct.unpack(">I", data[29:33])
    if zlib.crc32(b"IHDR" + ihdr) & 0xFFFFFFFF != crc:
        raise _bad(where, "PNG is corrupt (IHDR checksum mismatch)")
    w, h = struct.unpack(">II", ihdr[:8])
    if w < 1 or h < 1:
        raise _bad(where, "PNG has zero width or height")
    if w > LIMITS.max_image_side or h > LIMITS.max_image_side or w * h > LIMITS.max_image_pixels:
        raise _bad(where, f"PNG is {w}x{h}; limit is {LIMITS.max_image_side}px per side and "
                          f"{LIMITS.max_image_pixels} pixels", "payload_too_large", 413)
    if not data.endswith(_IEND):
        raise _bad(where, "PNG is truncated (IEND missing)")
    return Png(data, w, h)
