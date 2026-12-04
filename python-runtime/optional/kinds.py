"""
The value rules of the field kinds beyond text, number, boolean, date and email: datetime, money, url, phone, percent and
tags, and the money column type. Copied as is into an app that has such a field (server/kinds.py); the TypeScript app's
src/shared/kinds.ts is the same rules, and the generated contract tests hold the two to one behaviour.
"""

import datetime
import re
from decimal import Decimal
from typing import Any

from sqlalchemy import BigInteger
from sqlalchemy.types import TypeDecorator

from server.http import JS_SPACE, js_length

#: RFC 3339 with an offset, ASCII digits only (seconds and the fraction optional).
_RFC3339 = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.([0-9]+))?)?(Z|z|[+-][0-9]{2}:[0-9]{2})")
_NO_ZONE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?")
_EPOCH = datetime.datetime(1970, 1, 1, tzinfo=datetime.UTC)


def _instant(text: str) -> str | None:
    """The instant as it is stored and answered, ``YYYY-MM-DDTHH:mm:ss.sssZ`` in UTC, or None when it is not one (years 1000 to 9999)."""
    m = _RFC3339.fullmatch(text)
    if m is None:
        return None
    year, month, day, hour, minute = (int(m.group(i)) for i in range(1, 6))
    second = int(m.group(6) or 0)
    if hour > 23 or minute > 59 or second > 59:
        return None
    zone = m.group(8).upper()
    offset = 0 if zone == "Z" else (-1 if zone[0] == "-" else 1) * (int(zone[1:3]) * 60 + int(zone[4:6]))
    if abs(offset) > 23 * 60 + 59:
        return None
    try:
        local = datetime.datetime(year, month, day, hour, minute, second, int((m.group(7) or "")[:3].ljust(3, "0")) * 1000, tzinfo=datetime.UTC)
        utc = local - datetime.timedelta(minutes=offset)
    except (ValueError, OverflowError):
        return None
    if utc.year < 1000 or utc.year > 9999:
        return None
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


def datetime_problem(text: str) -> str | None:
    """Why a text is not a date-time: ``"zone"`` when it has no offset, ``"invalid"`` when it is not one at all, else None."""
    if _instant(text) is not None:
        return None
    return "zone" if _NO_ZONE.fullmatch(text) is not None else "invalid"


def normalize_datetime(text: str) -> str:
    """The date-time as stored: UTC, to the millisecond, with a Z. The text must be one (``datetime_problem``)."""
    return _instant(text) or text


def now_iso() -> str:
    """The current instant as stored: UTC, to the millisecond, with a Z."""
    utc = datetime.datetime.now(datetime.UTC)
    return utc.strftime("%Y-%m-%dT%H:%M:%S.") + f"{utc.microsecond // 1000:03d}Z"


_URL = re.compile(f"https?://[^{re.escape(JS_SPACE)}/?#]+[^{re.escape(JS_SPACE)}]*")
_PHONE = re.compile(r"[0-9 ()+.\-]+")


def is_url(text: str) -> bool:
    """A web address: http or https, a host, no whitespace."""
    return _URL.fullmatch(text) is not None


def is_phone(text: str) -> bool:
    """A phone number: 7 to 20 characters of digits, spaces and + - ( ) . with at least 7 digits."""
    return 7 <= len(text) <= 20 and _PHONE.fullmatch(text) is not None and sum(c in "0123456789" for c in text) >= 7


def has_two_decimals(value: float) -> bool:
    """At most two decimals, as a percentage is written (15, 12.5, 0.25)."""
    x = value * 100
    return abs(x - round(x)) < 1e-7


_MONEY = re.compile(r"-?([0-9]+)(?:\.([0-9]+))?")
_MAX_SAFE = 9007199254740991


def money_problem(text: str, scale: int) -> str | None:
    """Why a text is not an amount at ``scale`` decimals: ``"format"``, ``"decimals"`` (more than the currency has) or ``"big"`` (over 2^53 minor units)."""
    m = _MONEY.fullmatch(text)
    if m is None:
        return "format"
    if len(m.group(2) or "") > scale:
        return "decimals"
    return None if int(m.group(1) + (m.group(2) or "").ljust(scale, "0")) <= _MAX_SAFE else "big"


def money_minor(text: str, scale: int) -> int:
    """The amount in minor units (cents). The text must be an amount (``money_problem``)."""
    m = _MONEY.fullmatch(text)
    assert m is not None
    minor = int(m.group(1) + (m.group(2) or "").ljust(scale, "0")[:scale])
    return -minor if text.startswith("-") else minor


def decimal_of_minor(minor: int, scale: int) -> str:
    """The decimal string of an amount in minor units: 1250 at 2 is ``12.50``."""
    digits = str(abs(minor)).rjust(scale + 1, "0")
    sign = "-" if minor < 0 else ""
    return f"{sign}{digits[: len(digits) - scale]}" + (f".{digits[-scale:]}" if scale > 0 else "")


def divide_half_even(total: int, count: int) -> int:
    """An integer sum divided by a count, rounded half to even: the average of money, in minor units."""
    return int((Decimal(total) / Decimal(count)).quantize(Decimal(1), rounding="ROUND_HALF_EVEN"))


class Money(TypeDecorator[Any]):
    """An amount at ``scale`` decimals, stored as a BIGINT of minor units and handled as a decimal string."""

    impl = BigInteger
    cache_ok = True

    def __init__(self, scale: int) -> None:
        super().__init__()
        self.scale = scale

    def process_bind_param(self, value: Any, dialect: Any) -> int | None:
        return None if value is None else money_minor(value, self.scale)

    def process_result_value(self, value: Any, dialect: Any) -> str | None:
        return None if value is None else decimal_of_minor(int(value), self.scale)


def normalize_tags(raw: list[str], free: bool) -> list[str]:
    """The tags as stored: with a list of values, as listed; free tags are trimmed and lowercased. Duplicates collapse, order is kept."""
    out: list[str] = []
    for tag in raw:
        t = tag.strip(JS_SPACE).lower() if free else tag
        if t not in out:
            out.append(t)
    return out


def tags_problem(raw: list[str], values: list[str] | None, low: int, high: int, messages: dict[str, str]) -> str | None:
    """The first thing wrong with a list of tags, as the message, or None."""
    for tag in raw:
        if values is not None:
            if tag not in values:
                return messages["notOne"].replace("{tag}", tag)
        elif not 1 <= js_length(tag.strip(JS_SPACE)) <= 40 or "\0" in tag:
            return messages["length"]
    count = len(normalize_tags(raw, values is None))
    if count < low:
        return messages["min"]
    if count > high:
        return messages["max"]
    return None
