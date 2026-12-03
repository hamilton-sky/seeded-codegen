"""The registry's rules: counting seats, filling them from the waiting list."""

from __future__ import annotations

from collections.abc import Iterable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.errors import not_found
from server.models import Course, Enrolment, Student

MAX_CREDITS = 18


def _counts(
    s: Session, column: str, ids: Iterable[str]
) -> dict[str, tuple[int, int]]:
    ids = list(ids)
    out: dict[str, tuple[int, int]] = {i: (0, 0) for i in ids}
    if not ids:
        return out
    col = Enrolment.course_id if column == "course" else Enrolment.student_id
    rows = s.execute(
        select(col, Enrolment.status, func.count())
        .where(col.in_(ids), Enrolment.status.in_(("enrolled", "waitlisted")))
        .group_by(col, Enrolment.status)
    ).all()
    for key, status, n in rows:
        enrolled, waiting = out[key]
        if status == "enrolled":
            enrolled = int(n)
        else:
            waiting = int(n)
        out[key] = (enrolled, waiting)
    return out


def course_counts(s: Session, ids: Iterable[str]) -> dict[str, tuple[int, int]]:
    return _counts(s, "course", ids)


def student_counts(s: Session, ids: Iterable[str]) -> dict[str, tuple[int, int]]:
    return _counts(s, "student", ids)


def get_course(s: Session, course_id: str) -> Course:
    course = s.get(Course, course_id)
    if course is None:
        raise not_found(f"Course {course_id} not found")
    return course


def get_student(s: Session, student_id: str) -> Student:
    student = s.get(Student, student_id)
    if student is None:
        raise not_found(f"Student {student_id} not found")
    return student


def get_enrolment(s: Session, enrolment_id: str) -> Enrolment:
    enrolment = s.get(Enrolment, enrolment_id)
    if enrolment is None:
        raise not_found(f"Enrolment {enrolment_id} not found")
    return enrolment


def next_seq(s: Session) -> int:
    current = s.scalar(select(func.max(Enrolment.seq)))
    return (current or 0) + 1


def next_student_seq(s: Session) -> int:
    current = s.scalar(select(func.max(Student.seq)))
    return (current or 0) + 1


def fill_seats(s: Session, course_id: str) -> None:
    """Give free seats to the waiting list, longest waiting first."""
    s.flush()
    course = s.get(Course, course_id)
    if course is None:
        return
    enrolled = (
        s.scalar(
            select(func.count())
            .select_from(Enrolment)
            .where(Enrolment.course_id == course_id, Enrolment.status == "enrolled")
        )
        or 0
    )
    if enrolled >= course.capacity:
        return
    waiting = s.scalars(
        select(Enrolment)
        .where(Enrolment.course_id == course_id, Enrolment.status == "waitlisted")
        .order_by(Enrolment.seq)
    ).all()
    for e in waiting:
        if enrolled >= course.capacity:
            break
        e.status = "enrolled"
        enrolled += 1
    s.flush()


def carried_credits(s: Session, student_id: str) -> int:
    total = s.scalar(
        select(func.coalesce(func.sum(Course.credits), 0))
        .select_from(Enrolment)
        .join(Course, Course.id == Enrolment.course_id)
        .where(
            Enrolment.student_id == student_id,
            Enrolment.status.in_(("enrolled", "waitlisted")),
        )
    )
    return int(total or 0)
