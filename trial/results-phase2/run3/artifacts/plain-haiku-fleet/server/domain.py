"""Business rules that do not depend on the database: errors, times, money, odometer and fill-up checks."""

from collections.abc import Iterable
from datetime import UTC, datetime

FUELS: tuple[str, ...] = ("diesel", "petrol", "electric")


class ApiError(Exception):
    """An error the API answers with JSON `{"error": message}` and the given status."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def bad_request(message: str) -> ApiError:
    return ApiError(400, message)


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def not_found(message: str) -> ApiError:
    return ApiError(404, message)


def parse_zoned(text: str) -> datetime:
    """Parse an ISO 8601 date-time that must carry a time zone."""
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as err:
        raise ValueError("a time must look like 2026-03-02T07:45:00Z") from err
    if parsed.tzinfo is None:
        raise ValueError("a time needs a time zone, like 2026-03-02T07:45:00Z")
    return parsed


def to_naive_utc(moment: datetime) -> datetime:
    """Store times as naive UTC datetimes; SQLite compares them as text in this form."""
    return moment.astimezone(UTC).replace(tzinfo=None)


def format_utc(naive: datetime) -> str:
    """Answer a stored (naive UTC) time as ISO 8601 ending in Z."""
    text = naive.strftime("%Y-%m-%dT%H:%M:%S")
    if naive.microsecond:
        text += f".{naive.microsecond:06d}"
    return text + "Z"


def to_cents(euros: float | None) -> int | None:
    return None if euros is None else round(euros * 100)


def check_litres(fuel: str, tank: int | None, litres: float) -> None:
    if fuel == "electric":
        raise conflict("an electric van takes no fuel, so a reading cannot have litres")
    if tank is not None and litres > tank:
        raise conflict(f"{litres:g} litres is more than the van's tank of {tank} litres")


def check_fill(fuel: str, tank: int | None, litres: float | None, cost_cents: int | None) -> None:
    """A fill-up has both litres and cost; a reading without one has neither."""
    if (litres is None) != (cost_cents is None):
        raise bad_request("a fill-up needs both litres and cost; leave both out when there was no fill-up")
    if litres is None:
        return
    if litres <= 0:
        raise bad_request("litres must be more than zero")
    check_litres(fuel, tank, litres)


def check_odometer(others: Iterable[tuple[datetime, int]], read_at: datetime, odometer: int) -> None:
    """The odometer only goes up: no earlier reading may be higher, no later one lower."""
    for other_at, other_odometer in others:
        if other_at < read_at and other_odometer > odometer:
            raise conflict(f"odometer {odometer} is lower than {other_odometer} read earlier")
        if other_at > read_at and other_odometer < odometer:
            raise conflict(f"odometer {odometer} is lower than {other_odometer}, which was read later")
        if other_at == read_at and other_odometer != odometer:
            raise conflict("two readings at the same time must show the same odometer")
