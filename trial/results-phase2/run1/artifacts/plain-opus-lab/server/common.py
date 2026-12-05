"""Shared helpers: API errors, date-time parsing and formatting, query parameter parsing."""

from datetime import UTC, datetime

from starlette.datastructures import QueryParams


class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def now_utc() -> datetime:
    """Now, as a naive UTC datetime (how the database stores times)."""
    return datetime.now(UTC).replace(tzinfo=None)


def parse_aware(value: object, field: str) -> datetime:
    """Parse an ISO date-time that carries a zone; answer it as naive UTC."""
    text = value.strip() if isinstance(value, str) else ""
    if "T" not in text and " " not in text:
        raise ValueError(f"{field} must be a date-time with a time zone")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError(f"{field} must be a date-time with a time zone") from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError(f"{field} must have a time zone")
    return parsed.astimezone(UTC).replace(tzinfo=None)


def format_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.microsecond:
        return value.strftime("%Y-%m-%dT%H:%M:%S.") + f"{value.microsecond // 1000:03d}Z"
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def query_int(params: QueryParams, name: str, default: int, maximum: int) -> int:
    raw = params.get(name)
    if raw is None or raw == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ApiError(400, f"{name} must be a whole number") from None
    if value < 0 or value > maximum:
        raise ApiError(400, f"{name} must be between 0 and {maximum}")
    return value


def query_time(params: QueryParams, name: str) -> datetime | None:
    raw = params.get(name)
    if raw is None or raw == "":
        return None
    try:
        return parse_aware(raw, name)
    except ValueError as exc:
        raise ApiError(400, str(exc)) from None
