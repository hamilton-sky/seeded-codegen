"""Helpers shared by the routers."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation

from fastapi import Request

from ..errors import bad


def query(request: Request, name: str) -> str | None:
    value = request.query_params.get(name)
    if value is None or value.strip() == "":
        return None
    return value.strip()


def choice(request: Request, name: str, allowed: tuple[str, ...]) -> str | None:
    value = query(request, name)
    if value is not None and value not in allowed:
        raise bad(f"{name} must be one of {', '.join(allowed)}")
    return value


def number(request: Request, name: str) -> Decimal | None:
    value = query(request, name)
    if value is None:
        return None
    try:
        d = Decimal(value)
    except InvalidOperation as exc:
        raise bad(f"{name} must be a number") from exc
    if not d.is_finite():
        raise bad(f"{name} must be a number")
    return d


def boolean(request: Request, name: str) -> bool | None:
    value = query(request, name)
    if value is None:
        return None
    if value.lower() in ("true", "1", "yes"):
        return True
    if value.lower() in ("false", "0", "no"):
        return False
    raise bad(f"{name} must be true or false")
