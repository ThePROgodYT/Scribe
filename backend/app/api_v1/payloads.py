"""What an object may hold, by kind. Exact fields, exact types, bounded; nothing is trimmed or changed."""
from __future__ import annotations

import json
import unicodedata
from typing import Annotated, Any, Literal

from fastapi.exceptions import RequestValidationError
from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, ValidationError

MAX_PAYLOAD_BYTES = 32768
JOINERS = "‌‍"  # part of correct spelling in several Indian scripts


def _storable(v: str) -> str:
    """PostgreSQL stores every character but these two kinds. They are refused, never dropped."""
    if "\x00" in v or any("\ud800" <= c <= "\udfff" for c in v):
        raise ValueError("a null character or half of a surrogate pair cannot be stored")
    return v


def _whole(v: Any) -> Any:
    return int(v) if type(v) is float and v == v and abs(v) < 2**31 and v == int(v) else v  # JSON numbers arrive as floats


def one_line(limit: int, least: int = 1) -> Any:
    """Trimmed; no control characters, line ends or direction marks."""
    def check(v: str) -> str:
        v = v.strip()
        if not least <= len(v) <= limit or any((unicodedata.category(c)[0] == "C" and c not in JOINERS) or unicodedata.category(c) in ("Zl", "Zp") for c in v):
            raise ValueError(f"{least} to {limit} characters, without control characters")
        return v
    return AfterValidator(check)


def exact_text(limit: int, least: int = 0) -> Any:
    """Kept as it is: spaces, line ends and case."""
    return Annotated[str, Field(min_length=least, max_length=limit), AfterValidator(_storable)]


Text, Line = exact_text(20000), exact_text(300)
Whole = Annotated[int, BeforeValidator(_whole)]


def _number(v: Any) -> float:
    if type(v) not in (int, float) or not (v == 0 or 1e-12 <= abs(v) <= 1e12):  # also keeps the stored decimal short
        raise ValueError("a number: 0, or from 1e-12 to 1e12 in size")
    return float(v)


Number = Annotated[float, BeforeValidator(_number)]


class _Shape(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Paragraph(_Shape):
    text: Text


class Heading(_Shape):
    text: Line
    level: Annotated[Whole, Field(ge=1, le=3)]


class ListOf(_Shape):
    ordered: bool
    items: list[exact_text(2000)] = Field(max_length=200)  # type: ignore[valid-type]


class Variable(_Shape):
    symbol: Line
    meaning: Line
    unit: Line | None = None


class Equation(_Shape):
    latex: exact_text(5000, 1)  # type: ignore[valid-type]
    variables: list[Variable] = Field(default=[], max_length=50)


class Diagram(_Shape):
    labels: list[Line] = Field(max_length=100)


class Point(_Shape):
    x: Number
    y: Number


class Graph(_Shape):
    x_label: Line
    y_label: Line
    points: list[Point] = Field(max_length=1000)


class Code(_Shape):
    language: Line
    code: Text


class Music(_Shape):
    notation: Line
    text: Text


class Label(_Shape):
    text: Line


SHAPES: dict[str, type[_Shape]] = {"paragraph": Paragraph, "heading": Heading, "list": ListOf, "equation": Equation, "diagram": Diagram, "graph": Graph,
                                   "code": Code, "music": Music, "label": Label}
Kind = Literal["paragraph", "heading", "list", "equation", "diagram", "graph", "code", "music", "label"]


def invalid(where: tuple, why: str) -> RequestValidationError:
    return RequestValidationError([{"loc": where, "msg": why, "type": "value_error"}])


def read_payload(kind: str, data: dict[str, Any]) -> str:
    """The JSON to store, or a validation error that does not quote it."""
    try:
        shape = SHAPES[kind].model_validate(data)
    except ValidationError as e:
        raise RequestValidationError([{**x, "loc": ("body", "payload", *x["loc"])}
                                      for x in e.errors(include_input=False, include_context=False, include_url=False)]) from None
    out = json.dumps(shape.model_dump(exclude_none=True), ensure_ascii=False)
    if len(out.encode()) > MAX_PAYLOAD_BYTES:
        raise invalid(("body", "payload"), f"larger than {MAX_PAYLOAD_BYTES} bytes")
    return out
