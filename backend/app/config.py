"""Runtime configuration and hard limits. Everything here can be tightened via environment variables."""
from __future__ import annotations

import os


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


DEFAULT_CORS = "http://localhost:5173,http://localhost:4173"


def cors_origins() -> list[str]:
    raw = os.environ.get("SCRIBE_CORS_ORIGINS", DEFAULT_CORS)
    return [o.strip() for o in raw.split(",") if o.strip()]


class Limits:
    """Read at call time so tests can override through the environment."""

    @property
    def max_request_bytes(self) -> int:
        return _int("SCRIBE_MAX_REQUEST_BYTES", 12 * 1024 * 1024)

    @property
    def max_api_bytes(self) -> int:  # every call but /v1/exports
        return _int("SCRIBE_MAX_API_BYTES", 1024 * 1024)

    @property
    def max_parse_bytes(self) -> int:  # /v1/parse
        return _int("SCRIBE_MAX_PARSE_BYTES", 8 * 1024)

    @property
    def max_blocks(self) -> int:
        return _int("SCRIBE_MAX_BLOCKS", 2000)

    @property
    def max_inlines(self) -> int:  # per paragraph / heading / cell / list item
        return _int("SCRIBE_MAX_INLINES", 2000)

    @property
    def max_list_items(self) -> int:
        return _int("SCRIBE_MAX_LIST_ITEMS", 500)

    @property
    def max_table_rows(self) -> int:
        return _int("SCRIBE_MAX_TABLE_ROWS", 500)

    @property
    def max_table_cols(self) -> int:
        return _int("SCRIBE_MAX_TABLE_COLS", 20)

    @property
    def max_total_chars(self) -> int:
        return _int("SCRIBE_MAX_TOTAL_CHARS", 1_000_000)

    @property
    def max_tex_chars(self) -> int:
        return _int("SCRIBE_MAX_TEX_CHARS", 5000)

    @property
    def max_images(self) -> int:
        return _int("SCRIBE_MAX_IMAGES", 20)

    @property
    def max_image_bytes(self) -> int:  # decoded PNG
        return _int("SCRIBE_MAX_IMAGE_BYTES", 4 * 1024 * 1024)

    @property
    def max_image_side(self) -> int:
        return _int("SCRIBE_MAX_IMAGE_SIDE", 8000)

    @property
    def max_image_pixels(self) -> int:
        return _int("SCRIBE_MAX_IMAGE_PIXELS", 25_000_000)

    @property
    def pandoc_timeout(self) -> float:
        return float(os.environ.get("SCRIBE_PANDOC_TIMEOUT", 20))

    @property
    def typst_timeout(self) -> float:
        return float(os.environ.get("SCRIBE_TYPST_TIMEOUT", 30))

    @property
    def max_concurrent(self) -> int:
        return _int("SCRIBE_MAX_CONCURRENT", 4)


LIMITS = Limits()
