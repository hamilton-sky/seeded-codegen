"""The /samples router: the sample register and its moves."""

from typing import Any

from fastapi import APIRouter, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from server.common import ApiError, format_utc, now_utc, query_int, query_time
from server.db import DB, Handling, Sample
from server.handlings import handling_out
from server.schemas import KINDS, STATUSES, SampleCreate, SamplePatch

router = APIRouter()

# move -> (statuses it may start from, status it leads to)
TRANSITIONS: dict[str, tuple[frozenset[str], str]] = {
    "start": (frozenset({"received"}), "in-analysis"),
    "report": (frozenset({"in-analysis"}), "reported"),
    "dispose": (frozenset({"received", "reported"}), "disposed"),
}


def sample_out(sample: Sample) -> dict[str, Any]:
    return {
        "id": sample.id,
        "number": sample.number,
        "kind": sample.kind,
        "collectedAt": format_utc(sample.collected_at),
        "location": sample.location,
        "temperature": sample.temperature,
        "notes": sample.notes,
        "status": sample.status,
        "archivedAt": format_utc(sample.archived_at),
        "handlingCount": sample.handling_count,
    }


def find_sample(db: Session, sample_id: str) -> Sample:
    sample = db.get(Sample, sample_id)
    if sample is None:
        raise ApiError(404, f"sample {sample_id} not found")
    return sample


@router.get("")
def list_samples(request: Request, db: DB) -> dict[str, Any]:
    params = request.query_params
    limit = query_int(params, "limit", 25, 1000)
    offset = query_int(params, "offset", 0, 10**9)
    conditions: list[Any] = []

    archived = params.get("archived", "")
    if archived in ("", "exclude"):
        conditions.append(Sample.archived_at.is_(None))
    elif archived == "only":
        conditions.append(Sample.archived_at.is_not(None))
    elif archived != "include":
        raise ApiError(400, "archived must be include, exclude or only")

    kind = params.get("kind")
    if kind:
        if kind not in KINDS:
            raise ApiError(400, f"kind must be one of {', '.join(KINDS)}")
        conditions.append(Sample.kind == kind)
    status = params.get("status")
    if status:
        if status not in STATUSES:
            raise ApiError(400, f"status must be one of {', '.join(STATUSES)}")
        conditions.append(Sample.status == status)
    gte = query_time(params, "collectedAt.gte")
    if gte is not None:
        conditions.append(Sample.collected_at >= gte)
    lt = query_time(params, "collectedAt.lt")
    if lt is not None:
        conditions.append(Sample.collected_at < lt)
    q = (params.get("q") or "").strip().lower()
    if q:
        conditions.append(
            or_(
                func.lower(Sample.number).contains(q, autoescape=True),
                func.lower(Sample.location).contains(q, autoescape=True),
                func.lower(func.coalesce(Sample.notes, "")).contains(q, autoescape=True),
            )
        )

    total = db.scalar(select(func.count()).select_from(Sample).where(*conditions)) or 0
    rows = db.scalars(
        select(Sample)
        .where(*conditions)
        .order_by(Sample.collected_at.desc(), Sample.year.desc(), Sample.seq.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [sample_out(s) for s in rows], "total": total}


@router.post("", status_code=201)
def create_sample(body: SampleCreate, db: DB) -> dict[str, Any]:
    now = now_utc()
    year = now.year
    last = db.scalar(select(func.max(Sample.seq)).where(Sample.year == year)) or 0
    seq = last + 1
    sample = Sample(
        number=f"S-{year}-{seq:05d}",
        year=year,
        seq=seq,
        kind=body.kind,
        collected_at=body.collected_at,
        location=body.location,
        temperature=float(body.temperature),
        notes=body.notes,
        status="received",
        archived_at=None,
        handling_count=0,
        created_at=now,
    )
    db.add(sample)
    db.commit()
    return sample_out(sample)


@router.get("/{sample_id}")
def get_sample(sample_id: str, db: DB) -> dict[str, Any]:
    return sample_out(find_sample(db, sample_id))


@router.patch("/{sample_id}")
def patch_sample(
    sample_id: str, body: SamplePatch, db: DB
) -> dict[str, Any]:
    sample = find_sample(db, sample_id)
    sent = body.model_fields_set
    for name in ("kind", "collected_at", "location", "temperature"):
        if name in sent and getattr(body, name) is None:
            raise ApiError(400, f"{SamplePatch.model_fields[name].alias} must not be null")
    if sample.archived_at is not None:
        raise ApiError(409, "an archived sample cannot be changed; restore it first")
    if sample.status == "disposed":
        raise ApiError(409, "a disposed sample cannot be changed")
    if body.collected_at is not None and "collected_at" in sent:
        first = db.scalar(
            select(func.min(Handling.handled_at)).where(Handling.sample_id == sample.id)
        )
        if first is not None and body.collected_at > first:
            raise ApiError(409, "collectedAt cannot be after the sample's first log entry")
        sample.collected_at = body.collected_at
    if body.kind is not None:
        sample.kind = body.kind
    if body.location is not None:
        sample.location = body.location
    if body.temperature is not None:
        sample.temperature = float(body.temperature)
    if "notes" in sent:
        sample.notes = body.notes
    db.commit()
    return sample_out(sample)


@router.get("/{sample_id}/handlings")
def sample_handlings(sample_id: str, db: DB) -> dict[str, Any]:
    sample = find_sample(db, sample_id)
    rows = db.scalars(
        select(Handling)
        .where(Handling.sample_id == sample.id)
        .order_by(Handling.handled_at, Handling.position)
    ).all()
    return {"items": [handling_out(h, sample.number) for h in rows], "total": len(rows)}


@router.post("/{sample_id}/{move}")
def move_sample(sample_id: str, move: str, db: DB) -> dict[str, Any]:
    if move not in ("start", "report", "dispose", "archive", "restore"):
        raise ApiError(404, f"no move {move}")
    sample = find_sample(db, sample_id)
    if move == "restore":
        if sample.archived_at is None:
            raise ApiError(409, "only an archived sample can be restored")
        sample.archived_at = None
    elif sample.archived_at is not None:
        raise ApiError(409, "an archived sample cannot be moved; restore it first")
    elif move == "archive":
        if sample.status not in ("reported", "disposed"):
            raise ApiError(409, "only a reported or disposed sample can be archived")
        sample.archived_at = now_utc().replace(microsecond=0)
    else:
        sources, target = TRANSITIONS[move]
        if sample.status not in sources:
            raise ApiError(409, f"cannot {move} a sample that is {sample.status}")
        sample.status = target
    db.commit()
    return sample_out(sample)
