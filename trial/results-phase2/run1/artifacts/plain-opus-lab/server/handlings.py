"""The /handlings router: the append-only audit log."""

from typing import Any

from fastapi import APIRouter, Request
from sqlalchemy import func, select

from server.common import ApiError, format_utc, query_int
from server.db import DB, Handling, Sample
from server.schemas import STEPS, HandlingCreate

router = APIRouter()


def handling_out(handling: Handling, sample_number: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": handling.id,
        "sampleId": handling.sample_id,
        "handledBy": handling.handled_by,
        "handledAt": format_utc(handling.handled_at),
        "step": handling.step,
        "note": handling.note,
    }
    if sample_number is not None:
        out["sampleNumber"] = sample_number
    return out


@router.get("")
def list_handlings(request: Request, db: DB) -> dict[str, Any]:
    params = request.query_params
    limit = query_int(params, "limit", 100, 1000)
    offset = query_int(params, "offset", 0, 10**9)
    conditions: list[Any] = []
    handled_by = params.get("handledBy")
    if handled_by:
        conditions.append(func.lower(Handling.handled_by) == handled_by.strip().lower())
    sample_id = params.get("sampleId")
    if sample_id:
        conditions.append(Handling.sample_id == sample_id)
    step = params.get("step")
    if step:
        if step not in STEPS:
            raise ApiError(400, f"step must be one of {', '.join(STEPS)}")
        conditions.append(Handling.step == step)
    total = db.scalar(select(func.count()).select_from(Handling).where(*conditions)) or 0
    rows = db.execute(
        select(Handling, Sample.number)
        .join(Sample, Sample.id == Handling.sample_id)
        .where(*conditions)
        .order_by(Handling.handled_at, Handling.position)
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [handling_out(h, n) for h, n in rows], "total": total}


@router.post("", status_code=201)
def create_handling(body: HandlingCreate, db: DB) -> dict[str, Any]:
    sample = db.get(Sample, body.sample_id)
    if sample is None:
        raise ApiError(400, f"sampleId: unknown sample {body.sample_id}")
    if sample.archived_at is not None:
        raise ApiError(409, "an archived sample takes no new log entries; restore it first")
    if sample.status == "disposed":
        raise ApiError(409, "a disposed sample takes no new log entries")
    if body.handled_at < sample.collected_at:
        raise ApiError(409, "handledAt cannot be before the sample was collected")
    position = (db.scalar(select(func.max(Handling.position))) or 0) + 1
    handling = Handling(
        sample_id=sample.id,
        handled_by=body.handled_by,
        handled_at=body.handled_at,
        step=body.step,
        note=body.note,
        position=position,
    )
    db.add(handling)
    sample.handling_count = sample.handling_count + 1
    db.commit()
    return handling_out(handling, sample.number)


@router.get("/{handling_id}")
def get_handling(handling_id: str, db: DB) -> dict[str, Any]:
    handling = db.get(Handling, handling_id)
    if handling is None:
        raise ApiError(404, f"log entry {handling_id} not found")
    sample = db.get(Sample, handling.sample_id)
    return handling_out(handling, sample.number if sample else None)
