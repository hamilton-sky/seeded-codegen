"""The /samples router: the register and its moves."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from server.common import (
    bad_request,
    conflict,
    format_time,
    get_session,
    not_found,
    parse_int,
    parse_query_time,
    utcnow,
)
from server.db import Handling, Sample
from server.handlings import handling_json
from server.schemas import SampleCreate, SamplePatch

router = APIRouter()

KINDS = ("blood", "tissue", "water", "soil")
STATUSES = ("received", "in-analysis", "reported", "disposed")

SessionDep = Annotated[Session, Depends(get_session)]


def number_text(value: float) -> float | int:
    return int(value) if float(value).is_integer() else value


def sample_json(sample: Sample) -> dict[str, Any]:
    return {
        "id": sample.id,
        "number": sample.number,
        "kind": sample.kind,
        "collectedAt": format_time(sample.collected_at),
        "location": sample.location,
        "temperature": number_text(sample.temperature),
        "notes": sample.notes,
        "status": sample.status,
        "archivedAt": format_time(sample.archived_at),
        "handlingCount": sample.handling_count,
    }


def load(session: Session, sample_id: str) -> Sample:
    sample = session.get(Sample, sample_id)
    if sample is None:
        raise not_found(f"Sample {sample_id} not found")
    return sample


@router.get("")
def list_samples(request: Request, session: SessionDep) -> dict[str, Any]:
    params = request.query_params
    stmt = select(Sample)
    q = (params.get("q") or "").strip()
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Sample.number).like(like),
                func.lower(Sample.location).like(like),
                func.lower(func.coalesce(Sample.notes, "")).like(like),
            )
        )
    kind = params.get("kind")
    if kind:
        if kind not in KINDS:
            raise bad_request(f"kind must be one of {', '.join(KINDS)}")
        stmt = stmt.where(Sample.kind == kind)
    status = params.get("status")
    if status:
        if status not in STATUSES:
            raise bad_request(f"status must be one of {', '.join(STATUSES)}")
        stmt = stmt.where(Sample.status == status)
    gte = params.get("collectedAt.gte")
    if gte:
        stmt = stmt.where(Sample.collected_at >= parse_query_time(gte, "collectedAt.gte"))
    lt = params.get("collectedAt.lt")
    if lt:
        stmt = stmt.where(Sample.collected_at < parse_query_time(lt, "collectedAt.lt"))
    archived = params.get("archived")
    if archived not in (None, "", "include", "only", "exclude"):
        raise bad_request("archived must be include, only or exclude")
    if archived == "only":
        stmt = stmt.where(Sample.archived_at.is_not(None))
    elif archived != "include":
        stmt = stmt.where(Sample.archived_at.is_(None))
    limit = parse_int(params.get("limit"), "limit", 25, 1, 1000)
    offset = parse_int(params.get("offset"), "offset", 0, 0, 10**9)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(
        stmt.order_by(Sample.collected_at.desc(), Sample.year.desc(), Sample.seq.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [sample_json(s) for s in rows], "total": total}


@router.post("", status_code=201)
def create_sample(body: SampleCreate, session: SessionDep) -> dict[str, Any]:
    now = utcnow()
    year = now.year
    last = session.scalar(select(func.max(Sample.seq)).where(Sample.year == year)) or 0
    seq = last + 1
    sample = Sample(
        id=str(uuid.uuid4()),
        number=f"S-{year}-{seq:05d}",
        year=year,
        seq=seq,
        kind=body.kind,
        collected_at=body.collected_at,
        location=body.location,
        temperature=body.temperature,
        notes=body.notes,
        status="received",
        archived_at=None,
        handling_count=0,
        created_at=now,
    )
    session.add(sample)
    session.commit()
    return sample_json(sample)


@router.get("/{sample_id}")
def get_sample(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return sample_json(load(session, sample_id))


@router.patch("/{sample_id}")
def patch_sample(sample_id: str, body: SamplePatch, session: SessionDep) -> dict[str, Any]:
    sample = load(session, sample_id)
    fields = body.model_fields_set
    for name in ("kind", "collected_at", "location", "temperature"):
        if name in fields and getattr(body, name) is None:
            raise bad_request(f"{name.replace('_at', 'At')} must not be null")
    if sample.archived_at is not None:
        raise conflict("Sample is archived; restore it before changing it")
    if sample.status == "disposed":
        raise conflict("Sample is disposed; it cannot be changed")
    if "collected_at" in fields and body.collected_at is not None:
        earliest = session.scalar(
            select(func.min(Handling.handled_at)).where(Handling.sample_id == sample.id)
        )
        if earliest is not None and body.collected_at > earliest:
            raise conflict("collectedAt cannot be after the sample's first log entry")
        sample.collected_at = body.collected_at
    if "kind" in fields and body.kind is not None:
        sample.kind = body.kind
    if "location" in fields and body.location is not None:
        sample.location = body.location
    if "temperature" in fields and body.temperature is not None:
        sample.temperature = body.temperature
    if "notes" in fields:
        sample.notes = body.notes
    session.commit()
    return sample_json(sample)


@router.get("/{sample_id}/handlings")
def sample_handlings(sample_id: str, session: SessionDep) -> dict[str, Any]:
    sample = load(session, sample_id)
    rows = session.scalars(
        select(Handling)
        .where(Handling.sample_id == sample.id)
        .order_by(Handling.handled_at.asc(), Handling.seq.asc())
    ).all()
    return {"items": [handling_json(h) for h in rows], "total": len(rows)}


MOVES: dict[str, tuple[tuple[str, ...], str]] = {
    "start": (("received",), "in-analysis"),
    "report": (("in-analysis",), "reported"),
    "dispose": (("received", "reported"), "disposed"),
}


def _move(session: Session, sample_id: str, move: str) -> dict[str, Any]:
    sample = load(session, sample_id)
    if move == "restore":
        if sample.archived_at is None:
            raise conflict("Sample is not archived")
        sample.archived_at = None
    elif sample.archived_at is not None:
        raise conflict("Sample is archived; restore it first")
    elif move == "archive":
        if sample.status not in ("reported", "disposed"):
            raise conflict(f"Only a reported or disposed sample can be archived, not {sample.status}")
        sample.archived_at = utcnow()
    else:
        sources, target = MOVES[move]
        if sample.status not in sources:
            raise conflict(f"Cannot {move} a sample that is {sample.status}")
        sample.status = target
    session.commit()
    return sample_json(sample)


@router.post("/{sample_id}/start")
def start(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, sample_id, "start")


@router.post("/{sample_id}/report")
def report(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, sample_id, "report")


@router.post("/{sample_id}/dispose")
def dispose(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, sample_id, "dispose")


@router.post("/{sample_id}/archive")
def archive(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, sample_id, "archive")


@router.post("/{sample_id}/restore")
def restore(sample_id: str, session: SessionDep) -> dict[str, Any]:
    return _move(session, sample_id, "restore")
