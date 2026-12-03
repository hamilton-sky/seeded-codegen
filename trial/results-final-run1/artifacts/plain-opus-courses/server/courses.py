"""/courses"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.deps import SessionDep
from server.errors import bad_request, conflict
from server.logic import course_counts, fill_seats, get_course
from server.models import Course, Enrolment
from server.schemas import CourseCreate, CoursePatch, course_out, enrolment_out

router = APIRouter()


def _out(s: Session, c: Course) -> dict[str, Any]:
    enrolled, waiting = course_counts(s, [c.id])[c.id]
    return course_out(c, enrolled, waiting)


def _code_taken(s: Session, code: str, except_id: str | None = None) -> bool:
    q = select(Course.id).where(func.lower(Course.code) == code.lower())
    if except_id is not None:
        q = q.where(Course.id != except_id)
    return s.scalar(q) is not None


@router.get("")
def list_courses(
    s: SessionDep,
    department: str | None = None,
    status: str | None = None,
    level: int | None = None,
    limit: int = Query(10),
    offset: int = Query(0),
) -> dict[str, Any]:
    if limit < 1:
        raise bad_request("limit must be at least 1")
    if offset < 0:
        raise bad_request("offset must not be negative")
    q = select(Course)
    if department is not None:
        q = q.where(Course.department == department)
    if status is not None:
        q = q.where(Course.status == status)
    if level is not None:
        q = q.where(Course.level == level)
    total = s.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = s.scalars(q.order_by(Course.code, Course.id).limit(limit).offset(offset)).all()
    counts = course_counts(s, [c.id for c in rows])
    return {
        "items": [course_out(c, *counts[c.id]) for c in rows],
        "total": total,
    }


@router.post("", status_code=201)
def create_course(body: CourseCreate, s: SessionDep) -> dict[str, Any]:
    if _code_taken(s, body.code):
        raise conflict(f"Course code {body.code} is already taken")
    c = Course(
        code=body.code,
        title=body.title,
        department=body.department,
        level=body.level,
        credits=body.credits,
        capacity=body.capacity,
        status="open",
    )
    s.add(c)
    s.flush()
    return _out(s, c)


@router.get("/{course_id}")
def read_course(course_id: str, s: SessionDep) -> dict[str, Any]:
    return _out(s, get_course(s, course_id))


@router.patch("/{course_id}")
def update_course(course_id: str, body: CoursePatch, s: SessionDep) -> dict[str, Any]:
    c = get_course(s, course_id)
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is None:
            raise bad_request(f"{key} must not be null")
    if "code" in data and _code_taken(s, data["code"], c.id):
        raise conflict(f"Course code {data['code']} is already taken")
    for key, value in data.items():
        setattr(c, key, value)
    s.flush()
    fill_seats(s, c.id)
    return _out(s, c)


@router.delete("/{course_id}", status_code=204)
def delete_course(course_id: str, s: SessionDep) -> Response:
    c = get_course(s, course_id)
    used = s.scalar(select(Enrolment.id).where(Enrolment.course_id == c.id).limit(1))
    if used is not None:
        raise conflict("This course has sign-ups and cannot be deleted")
    s.delete(c)
    s.flush()
    return Response(status_code=204)


@router.get("/{course_id}/enrolments")
def course_enrolments(course_id: str, s: SessionDep) -> list[dict[str, Any]]:
    c = get_course(s, course_id)
    rows = s.scalars(
        select(Enrolment).where(Enrolment.course_id == c.id).order_by(Enrolment.seq)
    ).all()
    return [enrolment_out(e) for e in rows]


def _move(s: Session, course_id: str, frm: str, to: str, verb: str) -> dict[str, Any]:
    c = get_course(s, course_id)
    if c.status != frm:
        raise conflict(f"Cannot {verb} a course that is {c.status}")
    if to == "archived":
        waiting = s.scalar(
            select(Enrolment.id)
            .where(Enrolment.course_id == c.id, Enrolment.status == "waitlisted")
            .limit(1)
        )
        if waiting is not None:
            raise conflict("Cannot archive a course while students are on its waiting list")
    c.status = to
    s.flush()
    return _out(s, c)


@router.post("/{course_id}/close")
def close_course(course_id: str, s: SessionDep) -> dict[str, Any]:
    return _move(s, course_id, "open", "closed", "close")


@router.post("/{course_id}/reopen")
def reopen_course(course_id: str, s: SessionDep) -> dict[str, Any]:
    return _move(s, course_id, "closed", "open", "reopen")


@router.post("/{course_id}/archive")
def archive_course(course_id: str, s: SessionDep) -> dict[str, Any]:
    return _move(s, course_id, "closed", "archived", "archive")
