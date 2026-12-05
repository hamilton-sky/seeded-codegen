"""Per-request helpers: the database session and the JSON body."""

from __future__ import annotations

import json
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from .schemas import bad


def session(request: Request) -> Session:
    return Session(request.app.state.engine, expire_on_commit=False)


async def body_json(request: Request) -> Any:
    raw = await request.body()
    if not raw.strip():
        raise bad("the body must be a JSON object")
    try:
        return json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        raise bad("the body is not valid JSON") from None
