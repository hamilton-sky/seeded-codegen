from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.errors import not_found
from server.tables import CounterRow, HandlingRow, SampleRow
from server.times import format_time, from_db


def find_sample_or_none(session: Session, sample_id: str) -> SampleRow | None:
    return session.scalars(select(SampleRow).where(SampleRow.id == sample_id)).first()


def find_sample(session: Session, sample_id: str) -> SampleRow:
    row = find_sample_or_none(session, sample_id)
    if row is None:
        raise not_found("no such sample")
    return row


def handling_counts(session: Session, sample_ids: list[str]) -> dict[str, int]:
    if not sample_ids:
        return {}
    rows = session.execute(
        select(HandlingRow.sample_id, func.count())
        .where(HandlingRow.sample_id.in_(sample_ids))
        .group_by(HandlingRow.sample_id)
    ).all()
    return {sample_id: int(count) for sample_id, count in rows}


def handling_count(session: Session, sample_id: str) -> int:
    return handling_counts(session, [sample_id]).get(sample_id, 0)


def next_number(session: Session, year: int) -> str:
    """The next sample number of the year, S-<year>-<five digits>. Call under the unit of work lock."""
    counter = session.get(CounterRow, year)
    if counter is None:
        counter = CounterRow(year=year, last=0)
        session.add(counter)
    counter.last += 1
    if counter.last > 99999:
        raise ValueError("no sample numbers are left for this year")
    return f"S-{year}-{counter.last:05d}"


def sample_json(row: SampleRow, count: int) -> dict[str, object]:
    return {
        "id": row.id,
        "number": row.number,
        "kind": row.kind,
        "collectedAt": format_time(from_db(row.collected_at)),
        "location": row.location,
        "temperature": row.temperature,
        "notes": row.notes,
        "status": row.status,
        "archivedAt": None if row.archived_at is None else format_time(from_db(row.archived_at)),
        "handlingCount": count,
    }


def handling_json(row: HandlingRow) -> dict[str, object]:
    return {
        "id": row.id,
        "sampleId": row.sample_id,
        "handledBy": row.handled_by,
        "handledAt": format_time(from_db(row.handled_at)),
        "step": row.step,
        "note": row.note,
    }
