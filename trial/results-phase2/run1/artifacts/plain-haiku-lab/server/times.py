from datetime import UTC, datetime

from server.errors import bad_request


def utc_now() -> datetime:
    return datetime.now(UTC)


def to_db(value: datetime) -> datetime:
    """An aware datetime as the naive UTC value stored in the database."""
    return value.astimezone(UTC).replace(tzinfo=None)


def from_db(value: datetime) -> datetime:
    """A stored naive UTC value as an aware datetime."""
    return value.replace(tzinfo=UTC)


def format_time(value: datetime) -> str:
    """An aware datetime in the API's form: UTC, ending in Z."""
    utc = value.astimezone(UTC)
    text = utc.strftime("%Y-%m-%dT%H:%M:%S")
    if utc.microsecond:
        text += f".{utc.microsecond:06d}"
    return text + "Z"


def parse_query_time(text: str, name: str) -> datetime:
    """A date-time from a query parameter; it must carry a zone."""
    try:
        value = datetime.fromisoformat(text)
    except ValueError:
        raise bad_request(f"{name} must be a date-time with a zone") from None
    if value.tzinfo is None:
        raise bad_request(f"{name} must be a date-time with a zone")
    return value
