from __future__ import annotations

from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .deps import get_session
from .errors import ApiError
from .schemas import HandlingIn
from .service import find_sample, handling_json, to_stored
from .tables import HandlingRow

router = APIRouter(tags=["handlings"])


@router.get("", response_model=None)
def list_handlings(
    session: Annotated[Session, Depends(get_session)],
    handled_by: Annotated[str | None, Query(alias="handledBy")] = None,
    sample_id: Annotated[str | None, Query(alias="sampleId")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    stmt = select(HandlingRow)
    if handled_by is not None:
        stmt = stmt.where(HandlingRow.handled_by == handled_by)
    if sample_id is not None:
        stmt = stmt.where(HandlingRow.sample_id == sample_id)
    total = session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = session.scalars(
        stmt.order_by(HandlingRow.handled_at.desc(), HandlingRow.seq.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [handling_json(row) for row in rows], "total": int(total or 0)}


@router.post("", status_code=201, response_model=None)
def create_handling(
    body: HandlingIn,
    session: Annotated[Session, Depends(get_session)],
) -> dict[str, object]:
    sample = find_sample(session, body.sample_id)
    if sample is None:
        raise ApiError(400, "sampleId: no sample with that id")
    if sample.archived_at is not None:
        raise ApiError(409, "an archived sample takes no log entries")
    if sample.status == "disposed":
        raise ApiError(409, "nothing happens to a disposed sample")
    handled = to_stored(body.handled_at)
    if handled < sample.collected_at:
        raise ApiError(409, "the log entry is from before the sample was collected")
    row = HandlingRow(
        id=str(uuid4()),
        sample_id=sample.id,
        handled_by=body.handled_by,
        handled_at=handled,
        step=body.step,
        note=body.note,
    )
    session.add(row)
    session.commit()
    return handling_json(row)


@router.get("/{handling_id}", response_model=None)
def read_handling(
    handling_id: str,
    session: Annotated[Session, Depends(get_session)],
) -> dict[str, object]:
    row = session.scalar(select(HandlingRow).where(HandlingRow.id == handling_id))
    if row is None:
        raise ApiError(404, "no log entry with that id")
    return handling_json(row)
