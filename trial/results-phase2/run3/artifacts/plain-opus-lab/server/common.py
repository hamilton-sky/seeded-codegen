"""Shared helpers: errors, time handling, request parsing."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import Request
from pydantic import AwareDatetime, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

FUTURE_TOLERANCE = timedelta(seconds=5)


class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def bad_request(message: str) -> ApiError:
    return ApiError(400, message)


def not_found(message: str) -> ApiError:
    return ApiError(404, message)


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def to_naive_utc(value: datetime) -> datetime:
    return value.astimezone(UTC).replace(tzinfo=None)


def check_not_future(value: datetime, field: str) -> datetime:
    naive = to_naive_utc(value)
    if naive > utcnow() + FUTURE_TOLERANCE:
        raise ValueError(f"{field} must not be in the future")
    return naive


def format_time(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.replace(tzinfo=None).isoformat() + "Z"


_aware = TypeAdapter(AwareDatetime)


def parse_query_time(raw: str, name: str) -> datetime:
    try:
        return to_naive_utc(_aware.validate_python(raw))
    except ValidationError:
        raise bad_request(f"{name} must be a date-time with a time zone") from None


def parse_int(raw: str | None, name: str, default: int, minimum: int, maximum: int) -> int:
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        raise bad_request(f"{name} must be a whole number") from None
    if value < minimum or value > maximum:
        raise bad_request(f"{name} must be between {minimum} and {maximum}")
    return value


def validation_message(errors: list[Any]) -> str:
    parts: list[str] = []
    for err in errors:
        loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path")]
        msg = str(err.get("msg", "invalid"))
        msg = msg.removeprefix("Value error, ")
        parts.append(f"{'.'.join(loc)}: {msg}" if loc else msg)
    return "; ".join(parts) or "Invalid request"


def get_session(request: Request) -> Iterator[Session]:
    yield from request.app.state.db.session()
