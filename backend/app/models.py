"""Request models. Every field is bounded; unknown fields are rejected."""
from __future__ import annotations

import re
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Control characters other than tab/newline cannot be represented in XML 1.0 and are never legitimate text.
_BAD_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff￾￿]")
_LANG = re.compile(r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$")
_CODE_LANG = re.compile(r"^[A-Za-z0-9_+#.\-]{1,32}$")

Text = Annotated[str, Field(max_length=200_000)]


def _clean(v: str) -> str:
    if _BAD_CHARS.search(v):
        raise ValueError("contains control characters that cannot be stored in a document")
    return v


class _M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TextI(_M):
    t: Literal["text"]
    s: Text
    _c = field_validator("s")(_clean)


class StrongI(_M):
    t: Literal["strong"]
    s: Text
    _c = field_validator("s")(_clean)


class EmI(_M):
    t: Literal["em"]
    s: Text
    _c = field_validator("s")(_clean)


class CodeI(_M):
    t: Literal["code"]
    s: Text
    _c = field_validator("s")(_clean)


class MathI(_M):
    t: Literal["math"]
    tex: Annotated[str, Field(min_length=1, max_length=5000)]
    _c = field_validator("tex")(_clean)

    @field_validator("tex")
    @classmethod
    def _nonblank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("math is empty")
        return v


Inline = Annotated[Union[TextI, MathI, CodeI, StrongI, EmI], Field(discriminator="t")]
Inlines = list[Inline]


class Heading(_M):
    k: Literal["heading"]
    level: Annotated[int, Field(ge=1, le=3)]
    inlines: Inlines


class Para(_M):
    k: Literal["para"]
    inlines: Inlines


class ListB(_M):
    k: Literal["list"]
    ordered: bool
    items: list[Inlines]


class MathB(_M):
    k: Literal["math"]
    tex: Annotated[str, Field(min_length=1, max_length=5000)]
    alt: Annotated[str, Field(max_length=2000)] | None = None
    _c = field_validator("tex")(_clean)

    @field_validator("tex")
    @classmethod
    def _nonblank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("math is empty")
        return v


class CodeB(_M):
    k: Literal["code"]
    lang: str | None = None
    text: Text
    _c = field_validator("text")(_clean)

    @field_validator("lang")
    @classmethod
    def _lang(cls, v: str | None) -> str | None:
        if v is not None and v != "" and not _CODE_LANG.match(v):
            raise ValueError("invalid code language tag")
        return v or None


class TableB(_M):
    k: Literal["table"]
    header: list[Inlines]
    rows: list[list[Inlines]]
    caption: Annotated[str, Field(max_length=2000)] | None = None


class ImageB(_M):
    k: Literal["image"]
    png_base64: Annotated[str, Field(max_length=16_000_000)] | None = None
    svg: Annotated[str, Field(max_length=4_000_000)] | None = None
    alt: Annotated[str, Field(min_length=1, max_length=2000)]
    _c = field_validator("alt")(_clean)


DocBlock = Annotated[Union[Heading, Para, ListB, MathB, CodeB, TableB, ImageB], Field(discriminator="k")]


class ExportDoc(_M):
    title: Annotated[str, Field(min_length=1, max_length=300)]
    lang: str
    blocks: list[DocBlock]
    _c = field_validator("title")(_clean)

    @field_validator("lang")
    @classmethod
    def _lang(cls, v: str) -> str:
        if not _LANG.match(v):
            raise ValueError("lang must be a BCP 47 tag such as 'en', 'ta' or 'hi-IN'")
        return v


class ExportRequest(_M):
    format: Literal["docx", "pdf"]
    doc: ExportDoc
