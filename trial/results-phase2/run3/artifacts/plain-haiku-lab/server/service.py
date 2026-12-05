from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .errors import ApiError
from .tables import HandlingRow, SampleRow

# move -> (statuses it may start from, status it leaves the sample in)
TRANSITIONS: dict[str, tuple[frozenset[str], str]] = {
    "start": (frozenset({"received"}), "in-analysis"),
    "report": (frozenset({"in-analysis"}), "reported"),
    "dispose": (frozenset({"received", "reported"}), "disposed"),
}


def utc_now() -> datetime:
    """Current time as naive UTC, the form times are stored in."""
    return datetime.now(UTC).replace(tzinfo=None)


def to_stored(value: datetime) -> datetime:
    """A zoned time, as naive UTC."""
    return value.astimezone(UTC).replace(tzinfo=None)


def iso(value: datetime) -> str:
    """A stored (naive UTC) time as an ISO string ending in Z."""
    return value.replace(tzinfo=UTC).isoformat().replace("+00:00", "Z")


def sample_json(row: SampleRow, handling_count: int) -> dict[str, object]:
    return {
        "id": row.id,
        "number": row.number,
        "kind": row.kind,
        "collectedAt": iso(row.collected_at),
        "location": row.location,
        "temperature": row.temperature,
        "notes": row.notes,
        "status": row.status,
        "archivedAt": None if row.archived_at is None else iso(row.archived_at),
        "handlingCount": handling_count,
    }


def handling_json(row: HandlingRow) -> dict[str, object]:
    return {
        "id": row.id,
        "sampleId": row.sample_id,
        "handledBy": row.handled_by,
        "handledAt": iso(row.handled_at),
        "step": row.step,
        "note": row.note,
    }


def new_sample_number(session: Session, year: int) -> str:
    """S-<year>-<five digits>, counting up through the year."""
    prefix = f"S-{year}-"
    last = session.scalar(
        select(SampleRow.number)
        .where(SampleRow.number.like(f"{prefix}%"))
        .order_by(SampleRow.number.desc())
        .limit(1)
    )
    sequence = 1 if last is None else int(last[len(prefix) :]) + 1
    if sequence > 99999:
        raise ApiError(409, f"all sample numbers for {year} are used")
    return f"{prefix}{sequence:05d}"


def handling_counts(session: Session, sample_ids: list[str]) -> dict[str, int]:
    if not sample_ids:
        return {}
    rows = session.execute(
        select(HandlingRow.sample_id, func.count())
        .where(HandlingRow.sample_id.in_(sample_ids))
        .group_by(HandlingRow.sample_id)
    ).all()
    return {sample_id: int(count) for sample_id, count in rows}


def find_sample(session: Session, sample_id: str) -> SampleRow | None:
    return session.scalar(select(SampleRow).where(SampleRow.id == sample_id))


def get_sample(session: Session, sample_id: str) -> SampleRow:
    row = find_sample(session, sample_id)
    if row is None:
        raise ApiError(404, "no sample with that id")
    return row


def apply_move(session: Session, sample_id: str, move: str) -> SampleRow:
    row = get_sample(session, sample_id)
    if move == "restore":
        if row.archived_at is None:
            raise ApiError(409, "the sample is not archived")
        row.archived_at = None
        return row
    if row.archived_at is not None:
        raise ApiError(409, "the sample is archived; restore it first")
    if move == "archive":
        if row.status not in ("reported", "disposed"):
            raise ApiError(409, f"cannot archive a sample that is {row.status}")
        row.archived_at = utc_now()
        return row
    allowed, target = TRANSITIONS[move]
    if row.status not in allowed:
        raise ApiError(409, f"cannot {move} a sample that is {row.status}")
    row.status = target
    return row
