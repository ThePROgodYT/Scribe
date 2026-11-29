"""Best-effort missing-glyph detection for PDF export.

Typst silently draws a blank/notdef box when no installed font has a glyph. Typst gives no warning, so
we check the document's characters against the cmap tables of the fonts Typst can see.

Limits: characters in ranges the bundled Typst fonts cover (Latin, Greek, Cyrillic, general punctuation,
arrows and maths operators) are assumed covered and never checked. A glyph present in a font's cmap can
still be drawn badly (no shaping check).
"""
from __future__ import annotations

import threading
import unicodedata

_ASSUMED = (
    (0x0000, 0x052F),   # Latin, IPA, Greek, Cyrillic: bundled fonts
    (0x1E00, 0x1FFF),   # Latin extended additional, Greek extended
    (0x2000, 0x23FF),   # punctuation, super/subscripts, currency, letterlike, arrows, maths operators
    (0xFE00, 0xFE0F),   # variation selectors
    (0x200B, 0x200F),
)
_cmaps: dict[tuple[str, int], frozenset[int] | None] = {}
_lock = threading.Lock()


def _assumed(cp: int) -> bool:
    return any(a <= cp <= b for a, b in _ASSUMED)


def _cmap(path: str, index: int) -> frozenset[int] | None:
    key = (path, index)
    if key not in _cmaps:
        try:
            from fontTools.ttLib import TTFont
            f = TTFont(path, fontNumber=index, lazy=True)
            _cmaps[key] = frozenset(f.getBestCmap() or {})
            f.close()
        except Exception:  # unreadable font: treat as having no coverage
            _cmaps[key] = None
    return _cmaps[key]


def missing_glyphs(text: str) -> list[str]:
    """Characters in `text` that no font Typst can see has a glyph for."""
    need = {c for c in text if not c.isspace() and not _assumed(ord(c))
            and unicodedata.category(c) not in ("Cc", "Cf")}
    if not need:
        return []
    import typst
    with _lock:
        remaining = {ord(c) for c in need}
        for fi in typst.Fonts().fonts():
            p = getattr(fi, "path", None)
            if not p:
                continue
            cm = _cmap(p, getattr(fi, "index", 0) or 0)
            if cm:
                remaining -= cm
                if not remaining:
                    break
    return sorted(chr(c) for c in remaining)
