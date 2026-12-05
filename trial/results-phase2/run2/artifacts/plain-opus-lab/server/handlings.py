"""/handlings: the audit log. Entries are only ever added."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import Handling, Sample
from server.deps import get_session, page_params
from server.errors import bad_request, conflict, not_found
from server.schemas import HandlingCreate, handling_out, to_naive_utc

router = APIRouter()
sample_log = APIRouter()
SessionDep = Annotated[Session, Depends(get_session)]
ORDER = (Handling.handled_at.asc(), Handling.seq.asc())


@router.get("")
def list_handlings(request: Request, session: SessionDep) -> dict[str, Any]:
    params = request.query_params
    limit, offset = page_params(request)
    stmt = select(Handling)
    who = params.get("handledBy", "").strip()
    if who:
        stmt = stmt.where(func.lower(Handling.handled_by) == who.lower())
    sample_id = params.get("sampleId", "").strip()
    if sample_id:
        stmt = stmt.where(Handling.sample_id == sample_id)
    step = params.get("step", "").strip()
    if step:
        stmt = stmt.where(Handling.step == step)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(stmt.order_by(*ORDER).limit(limit).offset(offset)).all()
    return {"items": [handling_out(r) for r in rows], "total": total}


@router.post("", status_code=201)
def create_handling(body: HandlingCreate, session: SessionDep) -> dict[str, Any]:
    sample = session.get(Sample, body.sample_id)
    if sample is None:
        raise bad_request(f"sampleId: unknown sample {body.sample_id}")
    if sample.archived_at is not None:
        raise conflict(f"Sample {sample.number} is archived; it takes no new log entries")
    if sample.status == "disposed":
        raise conflict(f"Sample {sample.number} is disposed; nothing more happens to it")
    handled_at = to_naive_utc(body.handled_at)
    if handled_at < sample.collected_at:
        raise conflict("handledAt is before the sample was collected")
    last = session.scalar(select(func.max(Handling.seq))) or 0
    row = Handling(
        id=str(uuid.uuid4()),
        seq=last + 1,
        sample_id=sample.id,
        handled_by=body.handled_by,
        handled_at=handled_at,
        step=body.step,
        note=body.note,
    )
    session.add(row)
    sample.handling_count = (sample.handling_count or 0) + 1
    session.commit()
    return handling_out(row)


@router.get("/{handling_id}")
def get_handling(handling_id: str, session: SessionDep) -> dict[str, Any]:
    row = session.get(Handling, handling_id)
    if row is None:
        raise not_found(f"Log entry {handling_id} not found")
    return handling_out(row)


@sample_log.get("/{sample_id}/handlings")
def list_sample_log(sample_id: str, session: SessionDep) -> dict[str, Any]:
    if session.get(Sample, sample_id) is None:
        raise not_found(f"Sample {sample_id} not found")
    rows = session.scalars(
        select(Handling).where(Handling.sample_id == sample_id).order_by(*ORDER)
    ).all()
    return {"items": [handling_out(r) for r in rows], "total": len(rows)}
