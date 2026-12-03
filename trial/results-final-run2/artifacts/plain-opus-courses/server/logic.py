"""Shared rules: seat counts, credit load, the waiting list and JSON shapes."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from typing import Any

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from server.db import Course, Enrolment, Student
from server.errors import ApiError

MAX_CREDITS = 18
ACTIVE = ("enrolled", "waitlisted")

_lock = threading.Lock()


def get_session(request: Request) -> Iterator[Session]:
    """One session per request; requests run one at a time so seat counts never race."""
    factory: sessionmaker[Session] = request.app.state.sessionmaker
    with _lock, factory() as session:
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise


def next_seq(session: Session, model: type[Student | Enrolment]) -> int:
    current = session.scalar(select(func.max(model.seq)))
    return (current or 0) + 1


def _count(session: Session, column: Any, owner_id: str, status: str) -> int:
    return session.scalar(
        select(func.count()).select_from(Enrolment).where(column == owner_id, Enrolment.status == status)
    ) or 0


def course_counts(session: Session, course_id: str) -> tuple[int, int]:
    return (
        _count(session, Enrolment.course_id, course_id, "enrolled"),
        _count(session, Enrolment.course_id, course_id, "waitlisted"),
    )


def student_counts(session: Session, student_id: str) -> tuple[int, int]:
    return (
        _count(session, Enrolment.student_id, student_id, "enrolled"),
        _count(session, Enrolment.student_id, student_id, "waitlisted"),
    )


def student_credits(session: Session, student_id: str) -> int:
    total = session.scalar(
        select(func.sum(Course.credits))
        .join(Enrolment, Enrolment.course_id == Course.id)
        .where(Enrolment.student_id == student_id, Enrolment.status.in_(ACTIVE))
    )
    return int(total or 0)


def fill_seats(session: Session, course: Course) -> None:
    """Give free seats to the waiting list, longest waiting first."""
    session.flush()
    enrolled, _ = course_counts(session, course.id)
    free = course.capacity - enrolled
    if free <= 0:
        return
    waiting = session.scalars(
        select(Enrolment)
        .where(Enrolment.course_id == course.id, Enrolment.status == "waitlisted")
        .order_by(Enrolment.seq)
        .limit(free)
    ).all()
    for row in waiting:
        row.status = "enrolled"
    session.flush()


def get_or_404[T: (Course, Student, Enrolment)](session: Session, model: type[T], row_id: str, name: str) -> T:
    row = session.get(model, row_id)
    if row is None:
        raise ApiError(404, f"{name} {row_id} not found")
    return row


def course_json(session: Session, c: Course) -> dict[str, Any]:
    enrolled, waiting = course_counts(session, c.id)
    return {
        "id": c.id,
        "code": c.code,
        "title": c.title,
        "department": c.department,
        "level": c.level,
        "credits": c.credits,
        "capacity": c.capacity,
        "status": c.status,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def student_json(session: Session, s: Student) -> dict[str, Any]:
    enrolled, waiting = student_counts(session, s.id)
    return {
        "id": s.id,
        "fullName": s.full_name,
        "email": s.email,
        "year": s.year,
        "enrolledCount": enrolled,
        "waitlistCount": waiting,
    }


def enrolment_json(e: Enrolment) -> dict[str, Any]:
    return {"id": e.id, "courseId": e.course_id, "studentId": e.student_id, "status": e.status}
