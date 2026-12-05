"""The /handlings router: the append-only audit log."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.common import (
    bad_request,
    conflict,
    format_time,
    get_session,
    not_found,
    parse_int,
)
from server.db import Handling, Sample
from server.schemas import HandlingCreate

router = APIRouter()

SessionDep = Annotated[Session, Depends(get_session)]


def handling_json(handling: Handling) -> dict[str, Any]:
    return {
        "id": handling.id,
        "sampleId": handling.sample_id,
        "handledBy": handling.handled_by,
        "handledAt": format_time(handling.handled_at),
        "step": handling.step,
        "note": handling.note,
    }


@router.get("")
def list_handlings(request: Request, session: SessionDep) -> dict[str, Any]:
    params = request.query_params
    stmt = select(Handling)
    who = (params.get("handledBy") or "").strip()
    if who:
        stmt = stmt.where(func.lower(Handling.handled_by) == who.lower())
    sample_id = params.get("sampleId")
    if sample_id:
        stmt = stmt.where(Handling.sample_id == sample_id)
    step = params.get("step")
    if step:
        stmt = stmt.where(Handling.step == step)
    limit = parse_int(params.get("limit"), "limit", 25, 1, 1000)
    offset = parse_int(params.get("offset"), "offset", 0, 0, 10**9)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(
        stmt.order_by(Handling.handled_at.desc(), Handling.seq.desc()).limit(limit).offset(offset)
    ).all()
    return {"items": [handling_json(h) for h in rows], "total": total}


@router.post("", status_code=201)
def create_handling(body: HandlingCreate, session: SessionDep) -> dict[str, Any]:
    sample = session.get(Sample, body.sample_id)
    if sample is None:
        raise bad_request(f"sampleId: unknown sample {body.sample_id}")
    if sample.archived_at is not None:
        raise conflict("Sample is archived; it takes no new log entries")
    if sample.status == "disposed":
        raise conflict("Sample is disposed; nothing more happens to it")
    if body.handled_at < sample.collected_at:
        raise conflict("handledAt cannot be before the sample was collected")
    seq = (session.scalar(select(func.max(Handling.seq))) or 0) + 1
    handling = Handling(
        id=str(uuid.uuid4()),
        sample_id=sample.id,
        handled_by=body.handled_by,
        handled_at=body.handled_at,
        step=body.step,
        note=body.note,
        seq=seq,
    )
    session.add(handling)
    sample.handling_count = sample.handling_count + 1
    session.commit()
    return handling_json(handling)


@router.get("/{handling_id}")
def get_handling(handling_id: str, session: SessionDep) -> dict[str, Any]:
    handling = session.get(Handling, handling_id)
    if handling is None:
        raise not_found(f"Log entry {handling_id} not found")
    return handling_json(handling)
