"""/students"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from server.deps import SessionDep
from server.errors import bad_request, conflict
from server.logic import fill_seats, get_student, next_student_seq, student_counts
from server.models import Enrolment, Student
from server.schemas import StudentCreate, StudentPatch, enrolment_out, student_out

router = APIRouter()


def _out(s: Session, st: Student) -> dict[str, Any]:
    enrolled, waiting = student_counts(s, [st.id])[st.id]
    return student_out(st, enrolled, waiting)


def _email_taken(s: Session, email: str, except_id: str | None = None) -> bool:
    q = select(Student.id).where(func.lower(Student.email) == email.lower())
    if except_id is not None:
        q = q.where(Student.id != except_id)
    return s.scalar(q) is not None


@router.get("")
def list_students(s: SessionDep, year: int | None = None) -> list[dict[str, Any]]:
    q = select(Student)
    if year is not None:
        q = q.where(Student.year == year)
    rows = s.scalars(q.order_by(Student.seq)).all()
    counts = student_counts(s, [st.id for st in rows])
    return [student_out(st, *counts[st.id]) for st in rows]


@router.post("", status_code=201)
def create_student(body: StudentCreate, s: SessionDep) -> dict[str, Any]:
    if _email_taken(s, body.email):
        raise conflict(f"Email {body.email} is already taken")
    st = Student(
        full_name=body.full_name,
        email=body.email,
        year=body.year,
        seq=next_student_seq(s),
    )
    s.add(st)
    s.flush()
    return _out(s, st)


@router.get("/{student_id}")
def read_student(student_id: str, s: SessionDep) -> dict[str, Any]:
    return _out(s, get_student(s, student_id))


@router.patch("/{student_id}")
def update_student(
    student_id: str, body: StudentPatch, s: SessionDep
) -> dict[str, Any]:
    st = get_student(s, student_id)
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is None:
            raise bad_request(f"{key} must not be null")
    if "email" in data and _email_taken(s, data["email"], st.id):
        raise conflict(f"Email {data['email']} is already taken")
    for key, value in data.items():
        setattr(st, key, value)
    s.flush()
    return _out(s, st)


@router.delete("/{student_id}", status_code=204)
def delete_student(student_id: str, s: SessionDep) -> Response:
    st = get_student(s, student_id)
    rows = s.scalars(select(Enrolment).where(Enrolment.student_id == st.id)).all()
    freed = {e.course_id for e in rows if e.status == "enrolled"}
    for e in rows:
        s.delete(e)
    s.flush()
    s.delete(st)
    s.flush()
    for course_id in freed:
        fill_seats(s, course_id)
    return Response(status_code=204)


@router.get("/{student_id}/enrolments")
def student_enrolments(student_id: str, s: SessionDep) -> list[dict[str, Any]]:
    st = get_student(s, student_id)
    rows = s.scalars(
        select(Enrolment).where(Enrolment.student_id == st.id).order_by(Enrolment.seq)
    ).all()
    return [enrolment_out(e) for e in rows]
