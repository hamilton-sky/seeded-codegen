from __future__ import annotations

from datetime import datetime

from sqlalchemy import Float, ForeignKey, Integer, String, DateTime
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class SampleRow(Base):
    """A sample. Times are stored as naive UTC."""

    __tablename__ = "samples"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    number: Mapped[str] = mapped_column(String(20), unique=True)
    kind: Mapped[str] = mapped_column(String(10))
    collected_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    location: Mapped[str] = mapped_column(String(60))
    temperature: Mapped[float] = mapped_column(Float)
    notes: Mapped[str | None] = mapped_column(String(4000), nullable=True)
    status: Mapped[str] = mapped_column(String(20))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class HandlingRow(Base):
    """One log entry. Entries are written once and never changed or removed."""

    __tablename__ = "handlings"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    sample_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("samples.id"), index=True
    )
    handled_by: Mapped[str] = mapped_column(String(80), index=True)
    handled_at: Mapped[datetime] = mapped_column(DateTime)
    step: Mapped[str] = mapped_column(String(20))
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
