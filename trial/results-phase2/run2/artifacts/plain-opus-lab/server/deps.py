from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.orm import Session

from server.db import Database
from server.errors import bad_request


def get_session(request: Request) -> Iterator[Session]:
    db: Database = request.app.state.db
    yield from db.session()


def page_params(request: Request, default_limit: int = 25) -> tuple[int, int]:
    params = request.query_params
    try:
        limit = int(params.get("limit", default_limit))
        offset = int(params.get("offset", 0))
    except ValueError as exc:
        raise bad_request("limit and offset must be whole numbers") from exc
    if limit < 1 or limit > 1000:
        raise bad_request("limit must be between 1 and 1000")
    if offset < 0:
        raise bad_request("offset must not be negative")
    return limit, offset


def query_time(name: str, raw: str) -> datetime:
    text = raw.strip().replace(" ", "+")
    try:
        value = datetime.fromisoformat(text)
    except ValueError as exc:
        raise bad_request(f"{name} must be a date-time with a time zone") from exc
    if value.tzinfo is None:
        raise bad_request(f"{name} must be a date-time with a time zone")
    return value.astimezone(UTC).replace(tzinfo=None)
