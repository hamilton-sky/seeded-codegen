from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Query, Request
from sqlalchemy import func, select

from server.db import unit_of_work
from server.errors import bad_request, conflict, not_found
from server.schemas import HandlingIn
from server.store import find_sample, find_sample_or_none, handling_json
from server.tables import HandlingRow
from server.times import from_db, to_db, utc_now

router = APIRouter()
sample_log_router = APIRouter()


@router.get("")
def list_handlings(
    request: Request,
    handled_by: Annotated[str | None, Query(alias="handledBy")] = None,
    sample_id: Annotated[str | None, Query(alias="sampleId")] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    stmt = select(HandlingRow)
    if handled_by is not None:
        stmt = stmt.where(HandlingRow.handled_by == handled_by)
    if sample_id is not None:
        stmt = stmt.where(HandlingRow.sample_id == sample_id)
    with unit_of_work(request) as session:
        total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        rows = session.scalars(
            stmt.order_by(HandlingRow.handled_at.desc(), HandlingRow.seq.desc())
            .offset(offset)
            .limit(limit)
        ).all()
        return {"items": [handling_json(row) for row in rows], "total": total}


@router.post("", status_code=201)
def create_handling(body: HandlingIn, request: Request) -> dict[str, object]:
    if body.handledAt > utc_now():
        raise bad_request("handledAt is in the future")
    with unit_of_work(request) as session:
        sample = find_sample_or_none(session, body.sampleId)
        if sample is None:
            raise bad_request("no such sample")
        if sample.archived_at is not None:
            raise conflict("the sample is archived and takes no log entries")
        if sample.status == "disposed":
            raise conflict("the sample is disposed and takes no log entries")
        if body.handledAt < from_db(sample.collected_at):
            raise conflict("the entry is from before the sample was collected")
        row = HandlingRow(
            id=str(uuid4()),
            sample_id=sample.id,
            handled_by=body.handledBy,
            handled_at=to_db(body.handledAt),
            step=body.step,
            note=body.note,
        )
        session.add(row)
        session.flush()
        return handling_json(row)


@router.get("/{handling_id}")
def get_handling(handling_id: str, request: Request) -> dict[str, object]:
    with unit_of_work(request) as session:
        row = session.scalars(select(HandlingRow).where(HandlingRow.id == handling_id)).first()
        if row is None:
            raise not_found("no such log entry")
        return handling_json(row)


@sample_log_router.get("/{sample_id}/handlings")
def sample_log(sample_id: str, request: Request) -> dict[str, object]:
    """A sample's log, oldest first."""
    with unit_of_work(request) as session:
        find_sample(session, sample_id)
        rows = session.scalars(
            select(HandlingRow)
            .where(HandlingRow.sample_id == sample_id)
            .order_by(HandlingRow.handled_at, HandlingRow.seq)
        ).all()
        items = [handling_json(row) for row in rows]
        return {"items": items, "total": len(items)}
