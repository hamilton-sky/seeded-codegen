"""
Query-string helpers for list routes: paging and exact-match filters. Copied as is into every generated Python app
(server/listing.py), the counterpart of the TypeScript app's src/server/list.ts. Every value here comes from the
caller's URL.
"""

import math
import re
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import ColumnElement, and_, false
from starlette.datastructures import QueryParams

from server.http import MAX_SAFE_INTEGER, HttpError

FilterType = Literal["string", "number", "integer", "boolean"]

INT_MIN = -2147483648
INT_MAX = 2147483647

_DIGITS = re.compile(r"[0-9]+")
_NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?(e[+-][0-9]+)?")


def page_params(query: QueryParams, default_limit: int, max_limit: int) -> tuple[int, int]:
    """
    ``?limit=&offset=`` as the TypeScript app reads them: left out -> ``default_limit`` and 0; otherwise one value of
    digits only, a safe integer, and ``limit`` at most ``max_limit``. Anything else is a 400.
    """

    def read(key: str, fallback: int) -> int:
        values = query.getlist(key)
        if not values:
            return fallback
        raw = values[0]
        if len(values) > 1 or _DIGITS.fullmatch(raw) is None or len(raw.lstrip("0")) > 16 or int(raw) > MAX_SAFE_INTEGER:
            raise HttpError(400, f"{key} must be a non-negative integer")
        return int(raw)

    limit = read("limit", default_limit)
    if limit > max_limit:
        raise HttpError(400, f"limit must be at most {max_limit}")
    return limit, read("offset", 0)


def js_string(value: float) -> str:
    """JavaScript's String(n) for a finite number: the shortest round-trip digits, laid out as JavaScript does."""
    if value == 0:
        return "0"
    sign = "-" if value < 0 else ""
    parts = Decimal(repr(abs(float(value)))).as_tuple()
    all_digits = "".join(str(d) for d in parts.digits)
    exponent = parts.exponent
    assert isinstance(exponent, int)
    n = len(all_digits) + exponent  # the decimal point sits after n digits
    digits = all_digits.lstrip("0")
    n -= len(all_digits) - len(digits)
    digits = digits.rstrip("0")
    k = len(digits)
    if k <= n <= 21:
        return sign + digits + "0" * (n - k)
    if 0 < n <= 21:
        return sign + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * -n + digits
    e = n - 1
    mantissa = digits[0] + ("." + digits[1:] if k > 1 else "")
    return f"{sign}{mantissa}e{'+' if e >= 0 else '-'}{abs(e)}"


def parse_filter(text: str, kind: FilterType) -> str | int | float | bool | None:
    """
    The value ``?<field>=<text>`` matches, or None when the text is not a value of the field's type (then no row
    matches; text holding NUL matches nothing too). Booleans are ``true``/``false``; numbers are decimals written the
    way JSON writes them back (``7.25``, not ``7.250`` or ``7.0``); integers must also fit the column.
    """
    if kind == "string":
        return None if "\0" in text else text
    if kind == "boolean":
        return True if text == "true" else False if text == "false" else None
    if _NUMBER.fullmatch(text) is None or len(text) > 400:
        return None
    value = float(text)
    if not math.isfinite(value) or js_string(value) != text:
        return None
    if kind == "integer":
        if not value.is_integer() or value < INT_MIN or value > INT_MAX:
            return None
        return int(value)
    return value


def filter_where(query: QueryParams, filters: dict[str, tuple[ColumnElement[Any], FilterType]]) -> ColumnElement[bool] | None:
    """
    The WHERE condition of a list's filters: one exact match per filter present in the query (a repeated key uses its
    first value), ``false`` when a value does not parse, None when no filter is given.
    """
    conditions: list[ColumnElement[bool]] = []
    for name, (column, kind) in filters.items():
        values = query.getlist(name)
        if not values:
            continue
        value = parse_filter(values[0], kind)
        if value is None:
            return false()
        conditions.append(column == value)
    return and_(*conditions) if conditions else None
