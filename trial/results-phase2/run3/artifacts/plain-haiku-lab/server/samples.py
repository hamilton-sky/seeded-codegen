from __future__ import annotations

from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .deps import get_session
from .errors import ApiError
from .schemas import Kind, SampleIn, SamplePatch, SampleStatus, ZonedDateTime
from .service import (
    apply_move,
    get_sample,
    handling_counts,
    handling_json,
    new_sample_number,
    sample_json,
    to_stored,
    utc_now,
)
from .tables import HandlingRow, SampleRow

router = APIRouter(tags=["samples"])

MOVES = ("start", "report", "dispose", "archive", "restore")


def _render(session: Session, row: SampleRow) -> dict[str, object]:
    counts = handling_counts(session, [row.id])
    return sample_json(row, counts.get(row.id, 0))


@router.get("", response_model=None)
def list_samples(
    session: Annotated[Session, Depends(get_session)],
    q: Annotated[str | None, Query()] = None,
    kind: Annotated[Kind | None, Query()] = None,
    status: Annotated[SampleStatus | None, Query()] = None,
    collected_from: Annotated[ZonedDateTime | None, Query(alias="collectedAt.gte")] = None,
    collected_to: Annotated[ZonedDateTime | None, Query(alias="collectedAt.lt")] = None,
    archived: Annotated[Literal["include"] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    stmt = select(SampleRow)
    if archived != "include":
        stmt = stmt.where(SampleRow.archived_at.is_(None))
    if kind is not None:
        stmt = stmt.where(SampleRow.kind == kind)
    if status is not None:
        stmt = stmt.where(SampleRow.status == status)
    if collected_from is not None:
        stmt = stmt.where(SampleRow.collected_at >= to_stored(collected_from))
    if collected_to is not None:
        stmt = stmt.where(SampleRow.collected_at < to_stored(collected_to))
    if q:
        term = q.lower()
        stmt = stmt.where(
            or_(
                func.lower(SampleRow.number).contains(term, autoescape=True),
                func.lower(SampleRow.location).contains(term, autoescape=True),
                func.lower(func.coalesce(SampleRow.notes, "")).contains(term, autoescape=True),
            )
        )
    total = session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = session.scalars(
        stmt.order_by(SampleRow.collected_at.desc(), SampleRow.seq.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    counts = handling_counts(session, [row.id for row in rows])
    return {
        "items": [sample_json(row, counts.get(row.id, 0)) for row in rows],
        "total": int(total or 0),
    }


@router.post("", status_code=201, response_model=None)
def create_sample(
    body: SampleIn,
    session: Annotated[Session, Depends(get_session)],
) -> dict[str, object]:
    now = utc_now()
    row = SampleRow(
        id=str(uuid4()),
        number=new_sample_number(session, now.year),
        kind=body.kind,
        collected_at=to_stored(body.collected_at),
        location=body.location,
        temperature=float(body.temperature),
        notes=body.notes,
        status="received",
        archived_at=None,
    )
    session.add(row)
    session.commit()
    return _render(session, row)


@router.get("/{sample_id}", response_model=None)
def read_sample(
    sample_id: str,
    session: Annotated[Session, Depends(get_session)],
) -> dict[str, object]:
    return _render(session, get_sample(session, sample_id))


@router.patch("/{sample_id}", response_model=None)
def update_sample(
    sample_id: str,
    body: SamplePatch,
    session: Annotated[Session, Depends(get_session)],
) -> dict[str, object]:
    row = get_sample(session, sample_id)
    if row.archived_at is not None:
        raise ApiError(409, "an archived sample does not change; restore it first")
    if row.status == "disposed":
        raise ApiError(409, "nothing happens to a disposed sample")
    sent = body.model_fields_set
    for name in ("kind", "collected_at", "location", "temperature"):
        if name in sent and getattr(body, name) is None:
            raise ApiError(400, f"{name} cannot be empty")
    if "collected_at" in sent and body.collected_at is not None:
        collected = to_stored(body.collected_at)
        earliest = session.scalar(
            select(func.min(HandlingRow.handled_at)).where(HandlingRow.sample_id == sample_id)
        )
        if earliest is not None and earliest < collected:
            raise ApiError(409, "a log entry is from before the sample was collected")
        row.collected_at = collected
    if "kind" in sent and body.kind is not None:
        row.kind = body.kind
    if "location" in sent and body.location is not None:
        row.location = body.location
    if "temperature" in sent and body.temperature is not None:
        row.temperature = float(body.temperature)
    if "notes" in sent:
        row.notes = body.notes
    session.commit()
    return _render(session, row)


@router.get("/{sample_id}/handlings", response_model=None)
def sample_log(
    sample_id: str,
    session: Annotated[Session, Depends(get_session)],
) -> list[dict[str, object]]:
    get_sample(session, sample_id)
    rows = session.scalars(
        select(HandlingRow)
        .where(HandlingRow.sample_id == sample_id)
        .order_by(HandlingRow.handled_at.asc(), HandlingRow.seq.asc())
    ).all()
    return [handling_json(row) for row in rows]


def _register_move(move: str) -> None:
    @router.post(f"/{{sample_id}}/{move}", response_model=None)
    def _move(
        sample_id: str,
        session: Annotated[Session, Depends(get_session)],
    ) -> dict[str, object]:
        row = apply_move(session, sample_id, move)
        session.commit()
        return _render(session, row)


for _move_name in MOVES:
    _register_move(_move_name)
