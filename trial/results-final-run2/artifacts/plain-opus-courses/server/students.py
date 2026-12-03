"""/students: who signs up, and their sign-ups."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.db import Course, Enrolment, Student
from server.errors import ApiError
from server.logic import enrolment_json, fill_seats, get_or_404, get_session, next_seq, student_json
from server.schemas import StudentCreate, StudentUpdate

router = APIRouter()
DB = Annotated[Session, Depends(get_session)]


def _email_taken(session: Session, email: str, except_id: str | None = None) -> bool:
    query = select(Student.id).where(func.lower(Student.email) == email.lower())
    if except_id is not None:
        query = query.where(Student.id != except_id)
    return session.scalar(query) is not None


@router.get("")
def list_students(session: DB, year: int | None = None) -> list[dict[str, Any]]:
    query = select(Student).order_by(Student.seq)
    if year is not None:
        query = query.where(Student.year == year)
    return [student_json(session, s) for s in session.scalars(query).all()]


@router.post("", status_code=201)
def create_student(body: StudentCreate, session: DB) -> dict[str, Any]:
    if _email_taken(session, body.email):
        raise ApiError(409, f"email {body.email} is already taken")
    student = Student(
        seq=next_seq(session, Student), full_name=body.full_name, email=body.email, year=body.year
    )
    session.add(student)
    session.commit()
    return student_json(session, student)


@router.get("/{student_id}")
def get_student(student_id: str, session: DB) -> dict[str, Any]:
    return student_json(session, get_or_404(session, Student, student_id, "student"))


@router.patch("/{student_id}")
def update_student(student_id: str, body: StudentUpdate, session: DB) -> dict[str, Any]:
    student = get_or_404(session, Student, student_id, "student")
    changes = body.changes()
    email = changes.get("email")
    if isinstance(email, str) and _email_taken(session, email, student.id):
        raise ApiError(409, f"email {email} is already taken")
    for name, value in changes.items():
        setattr(student, name, value)
    session.commit()
    return student_json(session, student)


@router.delete("/{student_id}", status_code=204)
def delete_student(student_id: str, session: DB) -> Response:
    student = get_or_404(session, Student, student_id, "student")
    rows = session.scalars(select(Enrolment).where(Enrolment.student_id == student.id)).all()
    freed = {e.course_id for e in rows if e.status == "enrolled"}
    for row in rows:
        session.delete(row)
    session.delete(student)
    session.flush()
    for course_id in freed:
        course = session.get(Course, course_id)
        if course is not None:
            fill_seats(session, course)
    session.commit()
    return Response(status_code=204)


@router.get("/{student_id}/enrolments")
def student_enrolments(student_id: str, session: DB) -> list[dict[str, Any]]:
    student = get_or_404(session, Student, student_id, "student")
    rows = session.scalars(
        select(Enrolment).where(Enrolment.student_id == student.id).order_by(Enrolment.seq)
    ).all()
    return [enrolment_json(e) for e in rows]
