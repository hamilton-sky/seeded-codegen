"""/enrolments: sign-ups, seats and the waiting list."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from server.db import Course, Enrolment, Student
from server.errors import ApiError
from server.logic import (
    ACTIVE,
    MAX_CREDITS,
    course_counts,
    enrolment_json,
    fill_seats,
    get_or_404,
    get_session,
    next_seq,
    student_credits,
)
from server.schemas import EnrolmentCreate

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]


@router.get("")
def list_enrolments(
    session: DB,
    status: str | None = None,
    courseId: str | None = None,
    studentId: str | None = None,
) -> list[dict[str, Any]]:
    query = select(Enrolment).order_by(Enrolment.seq)
    if status:
        query = query.where(Enrolment.status == status)
    if courseId:
        query = query.where(Enrolment.course_id == courseId)
    if studentId:
        query = query.where(Enrolment.student_id == studentId)
    return [enrolment_json(e) for e in session.scalars(query).all()]


@router.post("", status_code=201)
def sign_up(body: EnrolmentCreate, session: DB) -> dict[str, Any]:
    course = session.get(Course, body.course_id)
    if course is None:
        raise ApiError(400, f"unknown course {body.course_id}")
    student = session.get(Student, body.student_id)
    if student is None:
        raise ApiError(400, f"unknown student {body.student_id}")
    if course.status != "open":
        raise ApiError(409, f"course {course.code} is {course.status} and takes no sign-ups")
    existing = session.scalar(
        select(Enrolment.id).where(
            Enrolment.course_id == course.id,
            Enrolment.student_id == student.id,
            Enrolment.status.in_(ACTIVE),
        )
    )
    if existing is not None:
        raise ApiError(409, f"{student.full_name} is already signed up for {course.code}")
    if course.level >= 400 and student.year < 3:
        raise ApiError(409, "400-level courses are only for students in their third or fourth year")
    load = student_credits(session, student.id)
    if load + course.credits > MAX_CREDITS:
        raise ApiError(
            409,
            f"{student.full_name} carries {load} credits; {course.code} would exceed {MAX_CREDITS}",
        )
    enrolled, _ = course_counts(session, course.id)
    row = Enrolment(
        seq=next_seq(session, Enrolment),
        course_id=course.id,
        student_id=student.id,
        status="enrolled" if enrolled < course.capacity else "waitlisted",
    )
    course.ever_signed_up = True
    session.add(row)
    session.commit()
    return enrolment_json(row)


@router.get("/{enrolment_id}")
def get_enrolment(enrolment_id: str, session: DB) -> dict[str, Any]:
    return enrolment_json(get_or_404(session, Enrolment, enrolment_id, "enrolment"))


@router.delete("/{enrolment_id}", status_code=204)
def delete_enrolment(enrolment_id: str, session: DB) -> Response:
    row = get_or_404(session, Enrolment, enrolment_id, "enrolment")
    had_seat = row.status == "enrolled"
    course = session.get(Course, row.course_id)
    session.delete(row)
    session.flush()
    if had_seat and course is not None:
        fill_seats(session, course)
    session.commit()
    return Response(status_code=204)


@router.post("/{enrolment_id}/drop")
def drop(enrolment_id: str, session: DB) -> dict[str, Any]:
    row = get_or_404(session, Enrolment, enrolment_id, "enrolment")
    if row.status == "dropped":
        raise ApiError(409, "this sign-up has already been dropped")
    had_seat = row.status == "enrolled"
    row.status = "dropped"
    if had_seat:
        course = session.get(Course, row.course_id)
        if course is not None:
            fill_seats(session, course)
    session.commit()
    return enrolment_json(row)
