"""Date-times: input must carry a zone, is stored as naive UTC, and is answered in UTC ending in Z."""

from datetime import UTC, datetime

from server.errors import ApiError


def now_utc() -> datetime:
    """The current time as naive UTC."""
    return datetime.now(UTC).replace(tzinfo=None)


def parse_zoned(value: object, field: str) -> datetime:
    """Parse a date-time with a zone and return it as naive UTC. Refuses no zone or a future time."""
    shape = f"{field} must be a date-time with a zone, like 2026-11-30T14:05:00Z"
    if not isinstance(value, str):
        raise ApiError(400, shape)
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        raise ApiError(400, shape) from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ApiError(400, f"{field} must include a time zone")
    utc = parsed.astimezone(UTC).replace(tzinfo=None)
    if utc > now_utc():
        raise ApiError(400, f"{field} cannot be in the future")
    return utc


def format_utc(value: datetime | None) -> str | None:
    """Answer a stored naive UTC date-time as ISO 8601 ending in Z."""
    if value is None:
        return None
    text = value.strftime("%Y-%m-%dT%H:%M:%S")
    if value.microsecond:
        text += f".{value.microsecond:06d}"
    return text + "Z"
