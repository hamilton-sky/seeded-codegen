"""
Query-string helpers for list routes: paging and exact-match filters. Copied as is into every generated Python app
(server/listing.py), the counterpart of the TypeScript app's src/server/list.ts. Every value here comes from the
caller's URL.
"""

import datetime
import math
import re
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import ColumnElement, Table, and_, false, func, literal, or_, select
from starlette.datastructures import QueryParams

from server.http import MAX_SAFE_INTEGER, HttpError

FilterType = Literal["string", "number", "integer", "boolean"]
#: How a range filter's bounds are read (the kind of the field says, src/model/kind-support.ts RangeType).
RangeKind = Literal["number", "integer", "date", "datetime", "instant", "money"]

#: The most words ``?q=`` reads; the rest are ignored.
MAX_SEARCH_WORDS = 8
#: The most ids a link field takes in one request.
MAX_LINK_IDS = 200

INT_MIN = -2147483648
INT_MAX = 2147483647

_DIGITS = re.compile(r"[0-9]+")
_NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?(e[+-][0-9]+)?")
_BOUND = re.compile(r"-?[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?")
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})")
_AMOUNT = re.compile(r"-?([0-9]+)(\.([0-9]+))?")
_DATETIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?")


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


def _is_date(text: str) -> bool:
    """A calendar date written YYYY-MM-DD (2031-02-30 is not one)."""
    if _DATE.fullmatch(text) is None:
        return False
    try:
        datetime.date.fromisoformat(text)
    except ValueError:
        return False
    return True


def parse_bound(query: QueryParams, param: str, kind: RangeKind, scale: int = 2) -> str | int | float | None:
    """
    The bound ``?<param>=<text>`` names: None when the parameter is absent or empty, else a number (for number and
    integer) or the text itself (date and datetime, which compare as text), as the field's type reads it; any other
    value is a 400 that names the parameter, as is a repeated key.
    """
    values = query.getlist(param)
    if not values or values[0] == "":
        return None
    if len(values) > 1:
        raise HttpError(400, f"{param} must be given once", param)
    raw = values[0]
    if kind in ("number", "integer"):
        if _BOUND.fullmatch(raw) is None or len(raw) > 400:
            raise HttpError(400, f"{param} must be a number", param)
        value = float(raw)
        if not math.isfinite(value):
            raise HttpError(400, f"{param} must be a number", param)
        if kind == "integer":
            if not value.is_integer() or value < INT_MIN or value > INT_MAX:
                raise HttpError(400, f"{param} must be a whole number", param)
            return int(value)
        return value
    if kind == "date":
        if not _is_date(raw):
            raise HttpError(400, f"{param} must be a date written YYYY-MM-DD", param)
        return raw
    if kind == "instant":
        # An instant is stored in UTC to the millisecond: the bound is written the same way, so text and time order agree.
        problem = f"{param} must be a date and time with a zone, written like 2031-01-31T09:30:00Z"
        if _INSTANT.fullmatch(raw) is None or not _is_date(raw[:10]):
            raise HttpError(400, problem, param)
        try:
            moment = datetime.datetime.fromisoformat(raw.replace(" ", "T").replace("Z", "+00:00"))
        except ValueError:
            raise HttpError(400, problem, param) from None
        return moment.astimezone(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    if kind == "money":
        # An amount is a decimal text at the currency's decimals, small enough to be whole minor units a bigint column holds.
        found = _AMOUNT.fullmatch(raw)
        if found is None or len(found.group(1)) > 15 - scale:
            raise HttpError(400, f"{param} must be an amount", param)
        if len(found.group(3) or "") > scale:
            raise HttpError(400, f"{param} must have at most {scale} decimals", param)
        return raw
    if _DATETIME.fullmatch(raw) is None or not _is_date(raw[:10]):
        raise HttpError(400, f"{param} must be a date and time written like 2031-01-31T09:30:00Z", param)
    return raw


def like_pattern(word: str) -> str:
    """``%word%`` for LIKE, with ``\\``, ``%`` and ``_`` escaped, so a word is always a plain substring."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", word) + "%"


def range_where(query: QueryParams, ranges: dict[str, tuple[Any, ...]]) -> ColumnElement[bool] | None:
    """
    The WHERE condition of a list's range filters: for each ``<field>Min=`` present, the column is at least it, and for
    each ``<field>Max=`` at most it (both inclusive). A bound that is not a value of the field's type is a 400.
    """
    conditions: list[ColumnElement[bool]] = []
    for name, (column, kind, *rest) in ranges.items():
        scale = rest[0] if rest else 2
        low = parse_bound(query, f"{name}Min", kind, scale)
        high = parse_bound(query, f"{name}Max", kind, scale)
        if low is not None:
            conditions.append(column >= low)
        if high is not None:
            conditions.append(column <= high)
    return and_(*conditions) if conditions else None


def any_where(query: QueryParams, filters: dict[str, tuple[ColumnElement[Any], FilterType]]) -> ColumnElement[bool] | None:
    """
    The WHERE condition of a list's any-of filters: ``?<field>=a&<field>=b`` matches a row whose value is one of them. A
    value that does not parse as the field's type is left out; when none is left, no row matches.
    """
    conditions: list[ColumnElement[bool]] = []
    for name, (column, kind) in filters.items():
        given = query.getlist(name)
        if not given:
            continue
        values = [v for v in (parse_filter(g, kind) for g in given) if v is not None]
        conditions.append(column.in_(values) if values else false())
    return and_(*conditions) if conditions else None


def contains_where(query: QueryParams, filters: dict[str, ColumnElement[Any]]) -> ColumnElement[bool] | None:
    """The WHERE condition of a list's contains filters: ``?<field>Contains=text`` is a case-insensitive substring."""
    conditions: list[ColumnElement[bool]] = []
    for name, column in filters.items():
        given = query.getlist(f"{name}Contains")
        if not given or given[0] == "":
            continue
        conditions.append(false() if "\0" in given[0] else column.ilike(like_pattern(given[0]), escape="\\"))
    return and_(*conditions) if conditions else None


def search_where(query: QueryParams, columns: list[ColumnElement[Any]]) -> ColumnElement[bool] | None:
    """
    The WHERE condition of ``?q=``: every word is a case-insensitive substring of at least one of ``columns`` (LIKE ...
    ESCAPE, with %, _ and \\ in the word escaped; SQLite folds the case of ASCII letters only). No ``q``, or a blank
    one, adds nothing.
    """
    given = query.getlist("q")
    if not given or not columns:
        return None
    if "\0" in given[0]:
        return false()
    words = given[0].split()[:MAX_SEARCH_WORDS]
    if not words:
        return None
    return and_(*(or_(*(c.ilike(like_pattern(w), escape="\\") for c in columns)) for w in words))


def sort_order(query: QueryParams, sortable: dict[str, tuple[ColumnElement[Any], bool]]) -> list[ColumnElement[Any]]:
    """
    The order ``?sort=<field>`` or ``?sort=-<field>`` asks for, as ORDER BY terms to put before the default ones (empty
    when none is asked for): nulls last either way; text sorts case-insensitively. A field not in ``sortable`` is a 400.
    """
    given = query.getlist("sort")
    if not given or given[0] == "":
        return []
    text = given[0]
    desc = text.startswith("-")
    field = text[1:] if desc else text
    if field not in sortable:
        raise HttpError(400, f"sort must be one of {', '.join(sortable)}, with a - in front for the other way round", "sort")
    column, is_text = sortable[field]
    key = func.lower(column) if is_text else column
    return [key.desc().nulls_last() if desc else key.asc().nulls_last()]


def link_where(
    query: QueryParams, links: dict[str, tuple[Table, ColumnElement[Any], ColumnElement[Any], ColumnElement[Any]]]
) -> ColumnElement[bool] | None:
    """
    The WHERE condition of a list's link filters: ``?tagIds=<id>`` (repeat it for any of several) keeps the rows linked
    to that row, by an EXISTS over the join table (its table, its own column, its other column, the listed table's id).
    """
    conditions: list[ColumnElement[bool]] = []
    for name, (table, own, other, row_id) in links.items():
        given = query.getlist(name)
        if not given:
            continue
        if any("\0" in g for g in given):
            return false()
        conditions.append(select(literal(1)).select_from(table).where(own == row_id, other.in_(given)).exists())
    return and_(*conditions) if conditions else None


def link_ids(body: dict[str, Any], field: str) -> list[str] | None:
    """
    The ids a link field of a body holds, deduplicated in order: None when the field is left out, else a list of strings
    (at most MAX_LINK_IDS). Anything else is a 400 naming the field.
    """
    if field not in body:
        return None
    value = body[field]
    if not isinstance(value, list) or any(not isinstance(v, str) for v in value):
        raise HttpError(400, f"{field} must be an array of ids", field)
    if len(value) > MAX_LINK_IDS:
        raise HttpError(400, f"{field} can hold at most {MAX_LINK_IDS} ids", field)
    return list(dict.fromkeys(value))
