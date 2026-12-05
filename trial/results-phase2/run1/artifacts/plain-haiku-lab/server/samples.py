from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Query, Request
from sqlalchemy import func, or_, select

from server.db import unit_of_work
from server.errors import bad_request, conflict
from server.schemas import Kind, SampleIn, SamplePatch, Status
from server.store import find_sample, handling_count, handling_counts, next_number, sample_json
from server.tables import HandlingRow, SampleRow
from server.times import from_db, parse_query_time, to_db, utc_now

router = APIRouter()


@router.get("")
def list_samples(
    request: Request,
    q: str | None = None,
    kind: Kind | None = None,
    status: Status | None = None,
    collected_gte: str | None = Query(None, alias="collectedAt.gte"),
    collected_lt: str | None = Query(None, alias="collectedAt.lt"),
    archived: Literal["include"] | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    stmt = select(SampleRow)
    if archived != "include":
        stmt = stmt.where(SampleRow.archived_at.is_(None))
    if q is not None and q.strip():
        needle = q.strip().lower()
        stmt = stmt.where(
            or_(
                func.lower(SampleRow.number).contains(needle, autoescape=True),
                func.lower(SampleRow.location).contains(needle, autoescape=True),
                func.lower(SampleRow.notes).contains(needle, autoescape=True),
            )
        )
    if kind is not None:
        stmt = stmt.where(SampleRow.kind == kind)
    if status is not None:
        stmt = stmt.where(SampleRow.status == status)
    if collected_gte is not None:
        gte = parse_query_time(collected_gte, "collectedAt.gte")
        stmt = stmt.where(SampleRow.collected_at >= to_db(gte))
    if collected_lt is not None:
        lt = parse_query_time(collected_lt, "collectedAt.lt")
        stmt = stmt.where(SampleRow.collected_at < to_db(lt))

    with unit_of_work(request) as session:
        total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        rows = session.scalars(
            stmt.order_by(SampleRow.collected_at.desc(), SampleRow.seq.desc())
            .offset(offset)
            .limit(limit)
        ).all()
        counts = handling_counts(session, [row.id for row in rows])
        return {"items": [sample_json(row, counts.get(row.id, 0)) for row in rows], "total": total}


@router.post("", status_code=201)
def create_sample(body: SampleIn, request: Request) -> dict[str, object]:
    now = utc_now()
    if body.collectedAt > now:
        raise bad_request("collectedAt is in the future")
    with unit_of_work(request) as session:
        try:
            number = next_number(session, now.year)
        except ValueError as error:
            raise conflict(str(error)) from None
        row = SampleRow(
            id=str(uuid4()),
            number=number,
            kind=body.kind,
            collected_at=to_db(body.collectedAt),
            location=body.location,
            temperature=body.temperature,
            notes=body.notes,
            status="received",
            archived_at=None,
        )
        session.add(row)
        session.flush()
        return sample_json(row, 0)


@router.get("/{sample_id}")
def get_sample(sample_id: str, request: Request) -> dict[str, object]:
    with unit_of_work(request) as session:
        row = find_sample(session, sample_id)
        return sample_json(row, handling_count(session, sample_id))


@router.patch("/{sample_id}")
def patch_sample(sample_id: str, body: SamplePatch, request: Request) -> dict[str, object]:
    sent = body.model_fields_set
    for name in ("kind", "collectedAt", "location", "temperature"):
        if name in sent and getattr(body, name) is None:
            raise bad_request(f"{name} cannot be null")
    if body.collectedAt is not None and body.collectedAt > utc_now():
        raise bad_request("collectedAt is in the future")

    with unit_of_work(request) as session:
        row = find_sample(session, sample_id)
        if row.archived_at is not None:
            raise conflict("the sample is archived and cannot be changed")
        if row.status == "disposed":
            raise conflict("the sample is disposed and cannot be changed")
        if body.collectedAt is not None:
            earliest = session.scalar(
                select(func.min(HandlingRow.handled_at)).where(HandlingRow.sample_id == sample_id)
            )
            if earliest is not None and from_db(earliest) < body.collectedAt:
                raise conflict("a log entry is from before the new collection time")
            row.collected_at = to_db(body.collectedAt)
        if body.kind is not None:
            row.kind = body.kind
        if body.location is not None:
            row.location = body.location
        if body.temperature is not None:
            row.temperature = body.temperature
        if "notes" in sent:
            row.notes = body.notes
        session.flush()
        return sample_json(row, handling_count(session, sample_id))


def _move(request: Request, sample_id: str, move: str) -> dict[str, object]:
    with unit_of_work(request) as session:
        row = find_sample(session, sample_id)
        if move == "restore":
            if row.archived_at is None:
                raise conflict("the sample is not archived")
            row.archived_at = None
        elif row.archived_at is not None:
            raise conflict("the sample is archived; restore it first")
        elif move == "start":
            if row.status != "received":
                raise conflict("only a received sample can go into analysis")
            row.status = "in-analysis"
        elif move == "report":
            if row.status != "in-analysis":
                raise conflict("only a sample in analysis can be reported")
            row.status = "reported"
        elif move == "dispose":
            if row.status not in ("received", "reported"):
                raise conflict("only a received or reported sample can be disposed of")
            row.status = "disposed"
        elif move == "archive":
            if row.status not in ("reported", "disposed"):
                raise conflict("only a reported or disposed sample can be archived")
            row.archived_at = to_db(utc_now())
        session.flush()
        return sample_json(row, handling_count(session, sample_id))


@router.post("/{sample_id}/start")
def start_sample(sample_id: str, request: Request) -> dict[str, object]:
    return _move(request, sample_id, "start")


@router.post("/{sample_id}/report")
def report_sample(sample_id: str, request: Request) -> dict[str, object]:
    return _move(request, sample_id, "report")


@router.post("/{sample_id}/dispose")
def dispose_sample(sample_id: str, request: Request) -> dict[str, object]:
    return _move(request, sample_id, "dispose")


@router.post("/{sample_id}/archive")
def archive_sample(sample_id: str, request: Request) -> dict[str, object]:
    return _move(request, sample_id, "archive")


@router.post("/{sample_id}/restore")
def restore_sample(sample_id: str, request: Request) -> dict[str, object]:
    return _move(request, sample_id, "restore")
