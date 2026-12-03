"""/courses: the catalogue, its status moves and its sign-ups."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import Course, Enrolment
from server.errors import ApiError
from server.logic import course_json, enrolment_json, fill_seats, get_or_404, get_session
from server.schemas import CourseCreate, CourseUpdate

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]


def _code_taken(session: Session, code: str, except_id: str | None = None) -> bool:
    query = select(Course.id).where(func.lower(Course.code) == code.lower())
    if except_id is not None:
        query = query.where(Course.id != except_id)
    return session.scalar(query) is not None


@router.get("")
def list_courses(
    session: DB,
    department: str | None = None,
    status: str | None = None,
    level: int | None = None,
    limit: Annotated[int, Query(ge=0)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    query = select(Course)
    if department is not None and department != "":
        query = query.where(Course.department == department)
    if status is not None and status != "":
        query = query.where(Course.status == status)
    if level is not None:
        query = query.where(Course.level == level)
    total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = session.scalars(query.order_by(Course.code).limit(limit).offset(offset)).all()
    return {"items": [course_json(session, c) for c in rows], "total": total}


@router.post("", status_code=201)
def create_course(body: CourseCreate, session: DB) -> dict[str, Any]:
    if _code_taken(session, body.code):
        raise ApiError(409, f"course code {body.code} is already taken")
    course = Course(
        code=body.code,
        title=body.title,
        department=body.department,
        level=body.level,
        credits=body.credits,
        capacity=body.capacity,
        status="open",
        ever_signed_up=False,
    )
    session.add(course)
    session.commit()
    return course_json(session, course)


@router.get("/{course_id}")
def get_course(course_id: str, session: DB) -> dict[str, Any]:
    return course_json(session, get_or_404(session, Course, course_id, "course"))


@router.patch("/{course_id}")
def update_course(course_id: str, body: CourseUpdate, session: DB) -> dict[str, Any]:
    course = get_or_404(session, Course, course_id, "course")
    changes = body.changes()
    if course.status == "archived" and changes:
        raise ApiError(409, "an archived course cannot be changed")
    code = changes.get("code")
    if isinstance(code, str) and _code_taken(session, code, course.id):
        raise ApiError(409, f"course code {code} is already taken")
    for name, value in changes.items():
        setattr(course, name, value)
    fill_seats(session, course)
    session.commit()
    return course_json(session, course)


@router.delete("/{course_id}", status_code=204)
def delete_course(course_id: str, session: DB) -> Response:
    course = get_or_404(session, Course, course_id, "course")
    has_rows = session.scalar(select(Enrolment.id).where(Enrolment.course_id == course.id).limit(1))
    if course.ever_signed_up or has_rows is not None:
        raise ApiError(409, "a course that students have signed up for cannot be deleted")
    session.delete(course)
    session.commit()
    return Response(status_code=204)


def _move(session: Session, course_id: str, allowed_from: str, to: str, verb: str) -> dict[str, Any]:
    course = get_or_404(session, Course, course_id, "course")
    if course.status != allowed_from:
        raise ApiError(409, f"cannot {verb} a course that is {course.status}")
    if to == "archived":
        waiting = session.scalar(
            select(Enrolment.id).where(Enrolment.course_id == course.id, Enrolment.status == "waitlisted")
        )
        if waiting is not None:
            raise ApiError(409, "cannot archive a course while students are on its waiting list")
    course.status = to
    session.commit()
    return course_json(session, course)


@router.post("/{course_id}/close")
def close_course(course_id: str, session: DB) -> dict[str, Any]:
    return _move(session, course_id, "open", "closed", "close")


@router.post("/{course_id}/reopen")
def reopen_course(course_id: str, session: DB) -> dict[str, Any]:
    return _move(session, course_id, "closed", "open", "reopen")


@router.post("/{course_id}/archive")
def archive_course(course_id: str, session: DB) -> dict[str, Any]:
    return _move(session, course_id, "closed", "archived", "archive")


@router.get("/{course_id}/enrolments")
def course_enrolments(course_id: str, session: DB) -> list[dict[str, Any]]:
    course = get_or_404(session, Course, course_id, "course")
    rows = session.scalars(
        select(Enrolment).where(Enrolment.course_id == course.id).order_by(Enrolment.seq)
    ).all()
    return [enrolment_json(e) for e in rows]
