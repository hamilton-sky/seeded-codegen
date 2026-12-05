"""SQLite engine, the two tables, and the migration runner."""

import uuid
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Float, ForeignKey, Integer, String, DateTime, create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent


class Base(DeclarativeBase):
    pass


def new_id() -> str:
    return str(uuid.uuid4())


class VanRow(Base):
    __tablename__ = "vans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    plate: Mapped[str] = mapped_column(String(10), unique=True)
    make: Mapped[str] = mapped_column(String(60))
    fuel: Mapped[str] = mapped_column(String(10))
    tank_litres: Mapped[float | None] = mapped_column(Float, nullable=True)


class ReadingRow(Base):
    __tablename__ = "readings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    van_id: Mapped[str] = mapped_column(ForeignKey("vans.id"), index=True)
    # Stored as naive UTC; the API answers with a trailing Z.
    read_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    odometer_km: Mapped[int] = mapped_column(Integer)
    litres: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    driver: Mapped[str] = mapped_column(String(80))


def make_engine(path: str | None) -> Engine:
    """An in-memory database when path is None or ':memory:', else the file at path."""
    if path is None or path == ":memory:":
        return create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
    return create_engine(f"sqlite:///{path}", connect_args={"check_same_thread": False})


def migrate(engine: Engine) -> None:
    """Bring the database to the latest Alembic revision."""
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
