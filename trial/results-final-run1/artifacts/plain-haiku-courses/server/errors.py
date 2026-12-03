from __future__ import annotations

from collections.abc import Sequence
from typing import Any


class ApiError(Exception):
    status_code: int = 400

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class BadRequest(ApiError):
    status_code = 400


class NotFound(ApiError):
    status_code = 404


class Conflict(ApiError):
    status_code = 409


def describe(errors: Sequence[Any]) -> str:
    """The first validation error as one readable line."""
    if not errors:
        return "invalid request"
    first = errors[0]
    loc = ".".join(str(part) for part in first.get("loc", ()) if part != "body")
    msg = str(first.get("msg", "invalid request"))
    return f"{loc}: {msg}" if loc else msg
