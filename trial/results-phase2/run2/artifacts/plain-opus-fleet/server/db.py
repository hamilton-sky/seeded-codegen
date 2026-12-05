"""Database: SQLAlchemy tables, engine creation and Alembic migrations."""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent


class Base(DeclarativeBase):
    pass


class Van(Base):
    __tablename__ = "vans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    plate: Mapped[str] = mapped_column(String(10), unique=True, nullable=False)
    make: Mapped[str] = mapped_column(String(60), nullable=False)
    fuel: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    tank_litres: Mapped[float | None] = mapped_column(Float, nullable=True)


class Reading(Base):
    __tablename__ = "readings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    van_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("vans.id"), nullable=False, index=True
    )
    # Naive UTC.
    read_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    odometer_km: Mapped[int] = mapped_column(Integer, nullable=False)
    litres: Mapped[float | None] = mapped_column(Float, nullable=True)
    cost_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    driver: Mapped[str] = mapped_column(String(80), nullable=False, index=True)


def make_engine(path: str | None = None) -> Engine:
    if path is None:
        path = os.environ.get("SQLITE_PATH") or None
    if path:
        engine = create_engine(
            f"sqlite:///{path}", connect_args={"check_same_thread": False}
        )
    else:
        engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )

    @event.listens_for(engine, "connect")
    def _fk(dbapi_conn, _record):  # type: ignore[no-untyped-def]
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    return engine


def migrate(engine: Engine) -> None:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
