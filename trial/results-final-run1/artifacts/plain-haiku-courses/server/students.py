from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.deps import get_session
from server.models import EnrolmentRow, StudentRow
from server.rules import add_student, edit_student, load_student, remove_student
from server.schemas import StudentIn
from server.serialize import enrolment_out, student_out

router = APIRouter(prefix="/students", tags=["students"])
Db = Annotated[Session, Depends(get_session)]


@router.get("")
def list_students(
    session: Db,
    year: int | None = None,
    limit: Annotated[int, Query(ge=1)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    stmt = select(StudentRow)
    if year is not None:
        stmt = stmt.where(StudentRow.year == year)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(stmt.order_by(StudentRow.email).offset(offset).limit(limit)).all()
    return {"items": [student_out(session, row) for row in rows], "total": int(total)}


@router.post("", status_code=201)
def create_student(body: StudentIn, session: Db) -> dict[str, object]:
    return student_out(session, add_student(session, body))


@router.get("/{student_id}")
def get_student(student_id: str, session: Db) -> dict[str, object]:
    return student_out(session, load_student(session, student_id))


@router.patch("/{student_id}")
def patch_student(student_id: str, body: dict[str, object], session: Db) -> dict[str, object]:
    row = load_student(session, student_id)
    edit_student(session, row, body)
    return student_out(session, row)


@router.delete("/{student_id}", status_code=204)
def delete_student(student_id: str, session: Db) -> Response:
    remove_student(session, load_student(session, student_id))
    return Response(status_code=204)


@router.get("/{student_id}/enrolments")
def student_enrolments(student_id: str, session: Db) -> list[dict[str, object]]:
    load_student(session, student_id)
    rows = session.scalars(
        select(EnrolmentRow)
        .where(EnrolmentRow.student_id == student_id)
        .order_by(EnrolmentRow.seq)
    ).all()
    return [enrolment_out(row) for row in rows]
