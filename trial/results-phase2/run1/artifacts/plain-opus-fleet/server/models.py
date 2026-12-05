import uuid
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def new_id() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    pass


class Van(Base):
    __tablename__ = "vans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    plate: Mapped[str] = mapped_column(String(10), unique=True)
    make: Mapped[str] = mapped_column(String(60))
    fuel: Mapped[str] = mapped_column(String(10))
    tank_litres: Mapped[float | None] = mapped_column(Float, nullable=True)


class Reading(Base):
    __tablename__ = "readings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    van_id: Mapped[str] = mapped_column(String(36), ForeignKey("vans.id"))
    read_at: Mapped[datetime] = mapped_column(DateTime)
    odometer_km: Mapped[int] = mapped_column(Integer)
    litres: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    driver: Mapped[str] = mapped_column(String(80))
