"""/enrolments"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from server.deps import SessionDep
from server.errors import bad_request, conflict
from server.logic import (
    MAX_CREDITS,
    carried_credits,
    fill_seats,
    get_enrolment,
    next_seq,
)
from server.models import Course, Enrolment, Student
from server.schemas import EnrolmentCreate, enrolment_out

router = APIRouter()


@router.get("")
def list_enrolments(
    s: SessionDep,
    status: str | None = None,
    courseId: str | None = None,
    studentId: str | None = None,
) -> list[dict[str, Any]]:
    q = select(Enrolment)
    if status is not None:
        q = q.where(Enrolment.status == status)
    if courseId is not None:
        q = q.where(Enrolment.course_id == courseId)
    if studentId is not None:
        q = q.where(Enrolment.student_id == studentId)
    return [enrolment_out(e) for e in s.scalars(q.order_by(Enrolment.seq)).all()]


@router.post("", status_code=201)
def create_enrolment(body: EnrolmentCreate, s: SessionDep) -> dict[str, Any]:
    course = s.get(Course, body.course_id)
    if course is None:
        raise bad_request(f"courseId: no course {body.course_id}")
    student = s.get(Student, body.student_id)
    if student is None:
        raise bad_request(f"studentId: no student {body.student_id}")
    if course.status != "open":
        raise conflict(f"Course {course.code} is {course.status} and takes no sign-ups")
    existing = s.scalar(
        select(Enrolment.id).where(
            Enrolment.course_id == course.id,
            Enrolment.student_id == student.id,
            Enrolment.status.in_(("enrolled", "waitlisted")),
        )
    )
    if existing is not None:
        raise conflict(f"{student.full_name} is already signed up for {course.code}")
    if course.level >= 400 and student.year < 3:
        raise conflict("400-level courses are only for students in their third or fourth year")
    carried = carried_credits(s, student.id)
    if carried + course.credits > MAX_CREDITS:
        raise conflict(
            f"{student.full_name} would carry {carried + course.credits} credits; "
            f"the most is {MAX_CREDITS}"
        )
    enrolled = (
        s.scalar(
            select(func.count())
            .select_from(Enrolment)
            .where(Enrolment.course_id == course.id, Enrolment.status == "enrolled")
        )
        or 0
    )
    waiting = (
        s.scalar(
            select(func.count())
            .select_from(Enrolment)
            .where(Enrolment.course_id == course.id, Enrolment.status == "waitlisted")
        )
        or 0
    )
    status = "enrolled" if enrolled < course.capacity and waiting == 0 else "waitlisted"
    e = Enrolment(
        course_id=course.id, student_id=student.id, status=status, seq=next_seq(s)
    )
    s.add(e)
    s.flush()
    return enrolment_out(e)


@router.get("/{enrolment_id}")
def read_enrolment(enrolment_id: str, s: SessionDep) -> dict[str, Any]:
    return enrolment_out(get_enrolment(s, enrolment_id))


@router.delete("/{enrolment_id}", status_code=204)
def delete_enrolment(enrolment_id: str, s: SessionDep) -> Response:
    e = get_enrolment(s, enrolment_id)
    had_seat = e.status == "enrolled"
    course_id = e.course_id
    s.delete(e)
    s.flush()
    if had_seat:
        fill_seats(s, course_id)
    return Response(status_code=204)


@router.post("/{enrolment_id}/drop")
def drop_enrolment(enrolment_id: str, s: SessionDep) -> dict[str, Any]:
    e = get_enrolment(s, enrolment_id)
    if e.status == "dropped":
        raise conflict("This sign-up has already been dropped")
    had_seat = e.status == "enrolled"
    e.status = "dropped"
    s.flush()
    if had_seat:
        fill_seats(s, e.course_id)
    return enrolment_out(e)
