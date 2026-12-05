from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class SampleRow(Base):
    """A sample. Datetimes are stored as naive UTC; the API adds the Z."""

    __tablename__ = "samples"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    number: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(10))
    collected_at: Mapped[datetime] = mapped_column(DateTime)
    location: Mapped[str] = mapped_column(String(60))
    temperature: Mapped[float] = mapped_column(Float)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class HandlingRow(Base):
    """One log entry. Written once; the API never changes or removes it."""

    __tablename__ = "handlings"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    sample_id: Mapped[str] = mapped_column(String(36), ForeignKey("samples.id"), index=True)
    handled_by: Mapped[str] = mapped_column(String(80), index=True)
    handled_at: Mapped[datetime] = mapped_column(DateTime)
    step: Mapped[str] = mapped_column(String(20))
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)


class CounterRow(Base):
    """The last number handed out in a year, so numbers count up per year."""

    __tablename__ = "sample_counters"

    year: Mapped[int] = mapped_column(Integer, primary_key=True)
    last: Mapped[int] = mapped_column(Integer)
