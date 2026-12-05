"""The /samples routes: the register, its moves, and each sample's handling log."""

from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Body, Request
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from server.db import CounterRow, Database, HandlingRow, SampleRow
from server.errors import ApiError
from server.timeutil import format_utc, now_utc, parse_zoned
from server.validation import (
    KINDS,
    SAMPLE_KEYS,
    STATUSES,
    SampleFields,
    body_dict,
    like_pattern,
    query_int,
    query_text,
    validate_sample,
)

router = APIRouter()

MOVES: tuple[str, ...] = ("start", "report", "dispose", "archive", "restore")
# move -> (status it must come from, status it leads to)
TRANSITIONS: dict[str, tuple[str, str]] = {
    "start": ("received", "in-analysis"),
    "report": ("in-analysis", "reported"),
}
MAX_NUMBER = 99999


def _db(request: Request) -> Database:
    db: Database = request.app.state.db
    return db


def _sample_json(row: SampleRow, handling_count: int) -> dict[str, Any]:
    return {
        "id": row.id,
        "number": row.number,
        "kind": row.kind,
        "collectedAt": format_utc(row.collected_at),
        "location": row.location,
        "temperature": row.temperature,
        "notes": row.notes,
        "status": row.status,
        "archivedAt": format_utc(row.archived_at),
        "handlingCount": handling_count,
    }


def _one(s: Session, sample_id: str) -> SampleRow:
    row = s.get(SampleRow, sample_id)
    if row is None:
        raise ApiError(404, f"no sample with id {sample_id}")
    return row


def _handling_count(s: Session, sample_id: str) -> int:
    return int(s.scalar(select(func.count()).select_from(HandlingRow).where(HandlingRow.sample_id == sample_id)) or 0)


def _counts(s: Session, ids: list[str]) -> dict[str, int]:
    if not ids:
        return {}
    rows = s.execute(
        select(HandlingRow.sample_id, func.count())
        .where(HandlingRow.sample_id.in_(ids))
        .group_by(HandlingRow.sample_id)
    ).all()
    return {str(sample_id): int(n) for sample_id, n in rows}


def _apply_move(row: SampleRow, move: str) -> None:
    if move == "restore":
        if row.archived_at is None:
            raise ApiError(409, "the sample is not archived")
        row.archived_at = None
        return
    if move == "archive":
        if row.archived_at is not None:
            raise ApiError(409, "the sample is already archived")
        if row.status not in ("reported", "disposed"):
            raise ApiError(409, "only a reported or disposed sample can be archived")
        row.archived_at = now_utc()
        return
    if row.archived_at is not None:
        raise ApiError(409, "an archived sample takes no moves; restore it first")
    if move == "dispose":
        if row.status not in ("received", "reported"):
            raise ApiError(409, f"a {row.status} sample cannot be disposed")
        row.status = "disposed"
        return
    from_status, to_status = TRANSITIONS[move]
    if row.status != from_status:
        raise ApiError(409, f"cannot {move} a {row.status} sample")
    row.status = to_status


@router.get("")
def list_samples(request: Request) -> dict[str, Any]:
    params = request.query_params
    db = _db(request)
    stmt = select(SampleRow)

    term = query_text(params, "q")
    if term is not None:
        pattern = like_pattern(term.lower())
        stmt = stmt.where(
            or_(
                func.lower(SampleRow.number).like(pattern, escape="\\"),
                func.lower(SampleRow.location).like(pattern, escape="\\"),
                func.lower(SampleRow.notes).like(pattern, escape="\\"),
            )
        )
    kind = query_text(params, "kind")
    if kind is not None:
        if kind not in KINDS:
            raise ApiError(400, "kind must be one of blood, tissue, water, soil")
        stmt = stmt.where(SampleRow.kind == kind)
    status = query_text(params, "status")
    if status is not None:
        if status not in STATUSES:
            raise ApiError(400, "status must be one of received, in-analysis, reported, disposed")
        stmt = stmt.where(SampleRow.status == status)
    gte = query_text(params, "collectedAt.gte")
    if gte is not None:
        stmt = stmt.where(SampleRow.collected_at >= parse_zoned(gte, "collectedAt.gte"))
    lt = query_text(params, "collectedAt.lt")
    if lt is not None:
        stmt = stmt.where(SampleRow.collected_at < parse_zoned(lt, "collectedAt.lt"))
    archived = query_text(params, "archived")
    if archived is None:
        stmt = stmt.where(SampleRow.archived_at.is_(None))
    elif archived != "include":
        raise ApiError(400, "archived must be include, or left out")

    limit = query_int(params, "limit", 25, 1, 1000)
    offset = query_int(params, "offset", 0, 0, 10**9)

    with db.lock, db.sessions() as s:
        total = int(s.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = list(
            s.scalars(
                stmt.order_by(SampleRow.collected_at.desc(), SampleRow.id.desc())
                .limit(limit)
                .offset(offset)
            )
        )
        counts = _counts(s, [row.id for row in rows])
        return {
            "items": [_sample_json(row, counts.get(row.id, 0)) for row in rows],
            "total": total,
        }


@router.post("", status_code=201)
def create_sample(request: Request, payload: Any = Body(default=None)) -> dict[str, Any]:
    fields: SampleFields = validate_sample(body_dict(payload))
    db = _db(request)
    with db.lock, db.sessions.begin() as s:
        year = now_utc().year
        counter = s.get(CounterRow, year)
        if counter is None:
            counter = CounterRow(year=year, last_number=0)
            s.add(counter)
        if counter.last_number >= MAX_NUMBER:
            raise ApiError(409, f"all sample numbers for {year} are used")
        counter.last_number += 1
        row = SampleRow(
            id=str(uuid4()),
            number=f"S-{year}-{counter.last_number:05d}",
            kind=fields.kind,
            collected_at=fields.collected_at,
            location=fields.location,
            temperature=fields.temperature,
            notes=fields.notes,
            status="received",
            archived_at=None,
        )
        s.add(row)
        s.flush()
        return _sample_json(row, 0)


@router.get("/{sample_id}")
def get_sample(sample_id: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    with db.lock, db.sessions() as s:
        row = _one(s, sample_id)
        return _sample_json(row, _handling_count(s, sample_id))


@router.patch("/{sample_id}")
def change_sample(sample_id: str, request: Request, payload: Any = Body(default=None)) -> dict[str, Any]:
    changes = body_dict(payload)
    db = _db(request)
    with db.lock, db.sessions.begin() as s:
        row = _one(s, sample_id)
        if row.archived_at is not None or row.status == "disposed":
            raise ApiError(409, "this sample can no longer be changed")
        merged: dict[str, Any] = {
            "kind": row.kind,
            "collectedAt": format_utc(row.collected_at),
            "location": row.location,
            "temperature": row.temperature,
            "notes": row.notes,
        }
        for key in SAMPLE_KEYS:
            if key in changes:
                merged[key] = changes[key]
        fields = validate_sample(merged)
        earliest = s.scalar(select(func.min(HandlingRow.handled_at)).where(HandlingRow.sample_id == sample_id))
        if earliest is not None and earliest < fields.collected_at:
            raise ApiError(409, "a log entry is from before the sample would have been collected")
        row.kind = fields.kind
        row.collected_at = fields.collected_at
        row.location = fields.location
        row.temperature = fields.temperature
        row.notes = fields.notes
        return _sample_json(row, _handling_count(s, sample_id))


@router.post("/{sample_id}/{move}")
def move_sample(sample_id: str, move: str, request: Request) -> dict[str, Any]:
    if move not in MOVES:
        raise ApiError(404, f"no move named {move}")
    db = _db(request)
    with db.lock, db.sessions.begin() as s:
        row = _one(s, sample_id)
        _apply_move(row, move)
        return _sample_json(row, _handling_count(s, sample_id))


@router.get("/{sample_id}/handlings")
def list_sample_handlings(sample_id: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    with db.lock, db.sessions() as s:
        _one(s, sample_id)
        rows = list(
            s.scalars(
                select(HandlingRow)
                .where(HandlingRow.sample_id == sample_id)
                .order_by(HandlingRow.handled_at, HandlingRow.seq)
            )
        )
        return {"items": [_handling_json(row) for row in rows], "total": len(rows)}


def _handling_json(row: HandlingRow) -> dict[str, Any]:
    return {
        "id": row.id,
        "sampleId": row.sample_id,
        "handledBy": row.handled_by,
        "handledAt": format_utc(row.handled_at),
        "step": row.step,
        "note": row.note,
    }
