"""SQLAlchemy table mappings. The schema itself comes from the Alembic migrations."""

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class VanRow(Base):
    __tablename__ = "vans"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    plate: Mapped[str] = mapped_column(String, unique=True)
    make: Mapped[str] = mapped_column(String)
    fuel: Mapped[str] = mapped_column(String)
    tank_litres: Mapped[int | None] = mapped_column(Integer, nullable=True)


class ReadingRow(Base):
    __tablename__ = "readings"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    van_id: Mapped[str] = mapped_column(ForeignKey("vans.id"))
    read_at: Mapped[str] = mapped_column(String)
    odometer_km: Mapped[int] = mapped_column(Integer)
    litres_milli: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    driver: Mapped[str] = mapped_column(String)
