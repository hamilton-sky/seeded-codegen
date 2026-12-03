"""SQLAlchemy tables. The schema itself is created and changed by the Alembic migrations in migrations/.

Each row has an internal `seq` (the primary key, which gives sign-up order) and a public text `id` (a UUID).
"""

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class CourseRow(Base):
    __tablename__ = "courses"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True)
    code: Mapped[str] = mapped_column(String, unique=True)
    title: Mapped[str] = mapped_column(String)
    department: Mapped[str] = mapped_column(String)
    level: Mapped[int] = mapped_column(Integer)
    credits: Mapped[int] = mapped_column(Integer)
    capacity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String)


class StudentRow(Base):
    __tablename__ = "students"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True)
    full_name: Mapped[str] = mapped_column(String)
    email: Mapped[str] = mapped_column(String, unique=True)
    year: Mapped[int] = mapped_column(Integer)


class EnrolmentRow(Base):
    __tablename__ = "enrolments"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String, unique=True)
    course_id: Mapped[str] = mapped_column(String, ForeignKey("courses.id"), index=True)
    student_id: Mapped[str] = mapped_column(String, ForeignKey("students.id"), index=True)
    status: Mapped[str] = mapped_column(String)
