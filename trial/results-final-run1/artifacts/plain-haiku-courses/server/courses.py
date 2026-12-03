from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.deps import get_session
from server.errors import BadRequest
from server.models import CourseRow, EnrolmentRow
from server.rules import (
    add_course,
    archive_course,
    close_course,
    edit_course,
    load_course,
    remove_course,
    reopen_course,
)
from server.schemas import COURSE_STATUSES, DEPARTMENTS, CourseIn
from server.serialize import course_out, enrolment_out

router = APIRouter(prefix="/courses", tags=["courses"])
Db = Annotated[Session, Depends(get_session)]


@router.get("")
def list_courses(
    session: Db,
    department: str | None = None,
    status: str | None = None,
    level: int | None = None,
    limit: Annotated[int, Query(ge=1)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, object]:
    if department is not None and department not in DEPARTMENTS:
        raise BadRequest(f"department must be one of {', '.join(DEPARTMENTS)}")
    if status is not None and status not in COURSE_STATUSES:
        raise BadRequest(f"status must be one of {', '.join(COURSE_STATUSES)}")
    stmt = select(CourseRow)
    if department is not None:
        stmt = stmt.where(CourseRow.department == department)
    if status is not None:
        stmt = stmt.where(CourseRow.status == status)
    if level is not None:
        stmt = stmt.where(CourseRow.level == level)
    total = session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = session.scalars(stmt.order_by(CourseRow.code).offset(offset).limit(limit)).all()
    return {"items": [course_out(session, row) for row in rows], "total": int(total)}


@router.post("", status_code=201)
def create_course(body: CourseIn, session: Db) -> dict[str, object]:
    return course_out(session, add_course(session, body))


@router.get("/{course_id}")
def get_course(course_id: str, session: Db) -> dict[str, object]:
    return course_out(session, load_course(session, course_id))


@router.patch("/{course_id}")
def patch_course(course_id: str, body: dict[str, object], session: Db) -> dict[str, object]:
    row = load_course(session, course_id)
    edit_course(session, row, body)
    return course_out(session, row)


@router.delete("/{course_id}", status_code=204)
def delete_course(course_id: str, session: Db) -> Response:
    remove_course(session, load_course(session, course_id))
    return Response(status_code=204)


@router.post("/{course_id}/close")
def close_route(course_id: str, session: Db) -> dict[str, object]:
    row = load_course(session, course_id)
    close_course(row)
    return course_out(session, row)


@router.post("/{course_id}/reopen")
def reopen_route(course_id: str, session: Db) -> dict[str, object]:
    row = load_course(session, course_id)
    reopen_course(row)
    return course_out(session, row)


@router.post("/{course_id}/archive")
def archive_route(course_id: str, session: Db) -> dict[str, object]:
    row = load_course(session, course_id)
    archive_course(session, row)
    return course_out(session, row)


@router.get("/{course_id}/enrolments")
def course_enrolments(course_id: str, session: Db) -> list[dict[str, object]]:
    load_course(session, course_id)
    rows = session.scalars(
        select(EnrolmentRow)
        .where(EnrolmentRow.course_id == course_id)
        .order_by(EnrolmentRow.seq)
    ).all()
    return [enrolment_out(row) for row in rows]
