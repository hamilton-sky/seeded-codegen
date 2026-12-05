"""The /handlings routes: the audit log. Entries are added and read, never changed or removed."""

from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Body, Request
from sqlalchemy import func, select

from server.db import Database, HandlingRow, SampleRow
from server.errors import ApiError
from server.samples import _handling_json
from server.timeutil import parse_zoned
from server.validation import body_dict, query_int, query_text, validate_handling

router = APIRouter()


def _db(request: Request) -> Database:
    db: Database = request.app.state.db
    return db


@router.get("")
def list_handlings(request: Request) -> dict[str, Any]:
    params = request.query_params
    db = _db(request)
    stmt = select(HandlingRow)
    sample_id = query_text(params, "sampleId")
    if sample_id is not None:
        stmt = stmt.where(HandlingRow.sample_id == sample_id)
    handled_by = query_text(params, "handledBy")
    if handled_by is not None:
        stmt = stmt.where(HandlingRow.handled_by == handled_by)
    limit = query_int(params, "limit", 25, 1, 1000)
    offset = query_int(params, "offset", 0, 0, 10**9)
    with db.lock, db.sessions() as s:
        total = int(s.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows = list(
            s.scalars(
                stmt.order_by(HandlingRow.handled_at, HandlingRow.seq).limit(limit).offset(offset)
            )
        )
        return {"items": [_handling_json(row) for row in rows], "total": total}


@router.post("", status_code=201)
def create_handling(request: Request, payload: Any = Body(default=None)) -> dict[str, Any]:
    fields = validate_handling(body_dict(payload))
    db = _db(request)
    with db.lock, db.sessions.begin() as s:
        sample = s.get(SampleRow, fields.sample_id)
        if sample is None:
            raise ApiError(400, "sampleId names no sample")
        if sample.archived_at is not None:
            raise ApiError(409, "an archived sample takes no log entries")
        if sample.status == "disposed":
            raise ApiError(409, "a disposed sample takes no log entries")
        if fields.handled_at < sample.collected_at:
            raise ApiError(409, "handledAt is before the sample was collected")
        row = HandlingRow(
            id=str(uuid4()),
            sample_id=sample.id,
            handled_by=fields.handled_by,
            handled_at=fields.handled_at,
            step=fields.step,
            note=fields.note,
        )
        s.add(row)
        s.flush()
        return _handling_json(row)


@router.get("/{handling_id}")
def get_handling(handling_id: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    with db.lock, db.sessions() as s:
        row = s.scalar(select(HandlingRow).where(HandlingRow.id == handling_id))
        if row is None:
            raise ApiError(404, f"no log entry with id {handling_id}")
        return _handling_json(row)
