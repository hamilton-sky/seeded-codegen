from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.deps import get_session
from server.errors import BadRequest
from server.models import EnrolmentRow
from server.rules import load_enrolment, remove_enrolment, drop, sign_up
from server.schemas import ENROLMENT_STATUSES, EnrolmentIn
from server.serialize import enrolment_out

router = APIRouter(prefix="/enrolments", tags=["enrolments"])
Db = Annotated[Session, Depends(get_session)]


@router.get("")
def list_enrolments(
    session: Db,
    status: str | None = None,
    courseId: str | None = None,
    studentId: str | None = None,
    limit: Annotated[int, Query(ge=1)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    if status is not None and status not in ENROLMENT_STATUSES:
        raise BadRequest(f"status must be one of {', '.join(ENROLMENT_STATUSES)}")
    stmt = select(EnrolmentRow)
    if status is not None:
        stmt = stmt.where(EnrolmentRow.status == status)
    if courseId is not None:
        stmt = stmt.where(EnrolmentRow.course_id == courseId)
    if studentId is not None:
        stmt = stmt.where(EnrolmentRow.student_id == studentId)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(stmt.order_by(EnrolmentRow.seq).offset(offset).limit(limit)).all()
    return {"items": [enrolment_out(row) for row in rows], "total": int(total)}


@router.post("", status_code=201)
def create_enrolment(body: EnrolmentIn, session: Db) -> dict[str, object]:
    return enrolment_out(sign_up(session, body.courseId, body.studentId))


@router.get("/{enrolment_id}")
def get_enrolment(enrolment_id: str, session: Db) -> dict[str, object]:
    return enrolment_out(load_enrolment(session, enrolment_id))


@router.post("/{enrolment_id}/drop")
def drop_route(enrolment_id: str, session: Db) -> dict[str, object]:
    row = load_enrolment(session, enrolment_id)
    drop(session, row)
    return enrolment_out(row)


@router.delete("/{enrolment_id}", status_code=204)
def delete_enrolment(enrolment_id: str, session: Db) -> Response:
    remove_enrolment(session, load_enrolment(session, enrolment_id))
    return Response(status_code=204)
