from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class VanRow(Base):
    __tablename__ = "vans"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    plate: Mapped[str] = mapped_column(Text, unique=True)
    make: Mapped[str] = mapped_column(Text)
    fuel: Mapped[str] = mapped_column(Text)
    tank_litres: Mapped[int | None] = mapped_column(Integer, nullable=True)


class ReadingRow(Base):
    __tablename__ = "readings"
    __table_args__ = (Index("ix_readings_van_read_at", "van_id", "read_at"),)

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    van_id: Mapped[str] = mapped_column(Text, ForeignKey("vans.id"))
    read_at: Mapped[datetime] = mapped_column(DateTime)
    odometer_km: Mapped[int] = mapped_column(Integer)
    litres: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    driver: Mapped[str] = mapped_column(Text)
