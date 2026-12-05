"""Times: parsed with a required zone, stored as fixed-width UTC text, answered in UTC with a Z."""

from datetime import UTC, datetime, timedelta

FUTURE_TOLERANCE = timedelta(seconds=5)


def parse_zoned(value: str) -> datetime:
    text = value.strip()
    if len(text) < 16 or "T" not in text.upper() and " " not in text:
        raise ValueError("must be a date and time with a time zone, like 2026-11-28T18:20:00Z")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError("must be a date and time with a time zone, like 2026-11-28T18:20:00Z") from None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("must include a time zone, like 2026-11-28T18:20:00Z")
    return parsed.astimezone(UTC)


def to_storage(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def now_storage() -> str:
    return to_storage(datetime.now(UTC))


def received_storage(value: str) -> str:
    """Checks a receivedAt value (zone required, not in the future) and gives its stored form."""
    moment = parse_zoned(value)
    if moment > datetime.now(UTC) + FUTURE_TOLERANCE:
        raise ValueError("cannot be in the future")
    return to_storage(moment)


def to_api(stored: str) -> str:
    whole, _, rest = stored.partition(".")
    fraction = rest.rstrip("Z").rstrip("0")
    if not fraction:
        return f"{whole}Z"
    return f"{whole}.{fraction}Z"
