"""/samples: the register."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from server.db import Handling, Sample
from server.deps import get_session, page_params, query_time
from server.errors import bad_request, conflict, not_found
from server.schemas import (
    KINDS,
    STATUSES,
    SampleCreate,
    SamplePatch,
    sample_out,
    to_naive_utc,
)

router = APIRouter()
SessionDep = Annotated[Session, Depends(get_session)]


def load(session: Session, sample_id: str) -> Sample:
    row = session.get(Sample, sample_id)
    if row is None:
        raise not_found(f"Sample {sample_id} not found")
    return row


def ensure_open(row: Sample) -> None:
    if row.archived_at is not None:
        raise conflict(f"Sample {row.number} is archived; restore it first")


@router.get("")
def list_samples(request: Request, session: SessionDep) -> dict[str, Any]:
    params = request.query_params
    limit, offset = page_params(request)
    stmt = select(Sample)
    if params.get("archived", "") not in ("include", "only"):
        stmt = stmt.where(Sample.archived_at.is_(None))
    elif params.get("archived") == "only":
        stmt = stmt.where(Sample.archived_at.is_not(None))
    q = params.get("q", "").strip()
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Sample.number).like(like),
                func.lower(Sample.location).like(like),
                func.lower(func.coalesce(Sample.notes, "")).like(like),
            )
        )
    kind = params.get("kind", "").strip()
    if kind:
        if kind not in KINDS:
            raise bad_request(f"kind must be one of {', '.join(KINDS)}")
        stmt = stmt.where(Sample.kind == kind)
    status = params.get("status", "").strip()
    if status:
        if status not in STATUSES:
            raise bad_request(f"status must be one of {', '.join(STATUSES)}")
        stmt = stmt.where(Sample.status == status)
    gte = params.get("collectedAt.gte", "").strip()
    if gte:
        stmt = stmt.where(Sample.collected_at >= query_time("collectedAt.gte", gte))
    lt = params.get("collectedAt.lt", "").strip()
    if lt:
        stmt = stmt.where(Sample.collected_at < query_time("collectedAt.lt", lt))
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(
        stmt.order_by(Sample.collected_at.desc(), Sample.year.desc(), Sample.seq.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [sample_out(r) for r in rows], "total": total}


@router.post("", status_code=201)
def create_sample(body: SampleCreate, session: SessionDep) -> dict[str, Any]:
    year = datetime.now(UTC).year
    last = session.scalar(select(func.max(Sample.seq)).where(Sample.year == year)) or 0
    seq = last + 1
    row = Sample(
        id=str(uuid.uuid4()),
        number=f"S-{year}-{seq:05d}",
        year=year,
        seq=seq,
        kind=body.kind,
        collected_at=to_naive_utc(body.collected_at),
        location=body.location,
        temperature=float(body.temperature),
        notes=body.notes,
        status="received",
        archived_at=None,
        handling_count=0,
    )
    session.add(row)
    session.commit()
    return sample_out(row)


@router.get("/{sample_id}")
def get_sample(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return sample_out(load(session, sample_id))


@router.patch("/{sample_id}")
def patch_sample(sample_id: str, body: SamplePatch, session: SessionDep) -> dict[str, Any]:
    row = load(session, sample_id)
    given = body.model_fields_set
    for name in ("kind", "collected_at", "location", "temperature"):
        if name in given and getattr(body, name) is None:
            raise bad_request(f"{name.replace('_at', 'At')} must not be null")
    ensure_open(row)
    if row.status == "disposed":
        raise conflict(f"Sample {row.number} is disposed; nothing about it changes")
    if body.collected_at is not None:
        new_time = to_naive_utc(body.collected_at)
        earliest = session.scalar(
            select(func.min(Handling.handled_at)).where(Handling.sample_id == row.id)
        )
        if earliest is not None and earliest < new_time:
            raise conflict("collectedAt would come after a logged handling of the sample")
        row.collected_at = new_time
    if body.kind is not None:
        row.kind = body.kind
    if body.location is not None:
        row.location = body.location
    if body.temperature is not None:
        row.temperature = float(body.temperature)
    if "notes" in given:
        row.notes = body.notes
    session.commit()
    return sample_out(row)


MOVES: dict[str, tuple[tuple[str, ...], str]] = {
    "start": (("received",), "in-analysis"),
    "report": (("in-analysis",), "reported"),
    "dispose": (("received", "reported"), "disposed"),
}


@router.post("/{sample_id}/archive")
def archive_sample(sample_id: str, session: SessionDep) -> dict[str, Any]:
    row = load(session, sample_id)
    if row.archived_at is not None:
        raise conflict(f"Sample {row.number} is already archived")
    if row.status not in ("reported", "disposed"):
        raise conflict(f"Only a reported or disposed sample can be archived, not one {row.status}")
    row.archived_at = datetime.now(UTC).replace(tzinfo=None)
    session.commit()
    return sample_out(row)


@router.post("/{sample_id}/restore")
def restore_sample(sample_id: str, session: SessionDep) -> dict[str, Any]:
    row = load(session, sample_id)
    if row.archived_at is None:
        raise conflict(f"Sample {row.number} is not archived")
    row.archived_at = None
    session.commit()
    return sample_out(row)


def make_move(move: str) -> None:
    sources, target = MOVES[move]

    def handler(sample_id: str, session: SessionDep) -> dict[str, Any]:
        row = load(session, sample_id)
        ensure_open(row)
        if row.status not in sources:
            raise conflict(f"Cannot {move} a sample that is {row.status}")
        row.status = target
        session.commit()
        return sample_out(row)

    handler.__name__ = f"{move}_sample"
    router.add_api_route(f"/{{sample_id}}/{move}", handler, methods=["POST"])


for _move in MOVES:
    make_move(_move)
