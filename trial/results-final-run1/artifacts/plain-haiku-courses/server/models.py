from __future__ import annotations

from sqlalchemy import Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class CourseRow(Base):
    __tablename__ = "courses"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    title: Mapped[str] = mapped_column(String)
    department: Mapped[str] = mapped_column(String)
    level: Mapped[int] = mapped_column(Integer)
    credits: Mapped[int] = mapped_column(Integer)
    capacity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String)
    # Set for good the first time anyone signs up; a course like that can't be deleted.
    had_signups: Mapped[bool] = mapped_column(Boolean, default=False)


class StudentRow(Base):
    __tablename__ = "students"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    full_name: Mapped[str] = mapped_column(String)
    email: Mapped[str] = mapped_column(String, unique=True)
    year: Mapped[int] = mapped_column(Integer)


class EnrolmentRow(Base):
    __tablename__ = "enrolments"

    # seq is the order sign-ups were made in: waitlists are served by it.
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True)
    course_id: Mapped[str] = mapped_column(String, ForeignKey("courses.id"))
    student_id: Mapped[str] = mapped_column(String, ForeignKey("students.id"))
    status: Mapped[str] = mapped_column(String)
