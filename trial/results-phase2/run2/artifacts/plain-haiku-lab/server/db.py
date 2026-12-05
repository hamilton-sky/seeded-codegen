"""SQLAlchemy tables and the database handle. The schema itself comes from the Alembic migrations."""

import threading
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent


class Base(DeclarativeBase):
    pass


class SampleRow(Base):
    __tablename__ = "samples"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    number: Mapped[str] = mapped_column(String(16), unique=True)
    kind: Mapped[str] = mapped_column(String(16))
    collected_at: Mapped[datetime] = mapped_column(DateTime)
    location: Mapped[str] = mapped_column(String(60))
    temperature: Mapped[float] = mapped_column(Float)
    notes: Mapped[str | None] = mapped_column(String(4000), nullable=True)
    status: Mapped[str] = mapped_column(String(16))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class HandlingRow(Base):
    __tablename__ = "handlings"

    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    id: Mapped[str] = mapped_column(String(36), unique=True)
    sample_id: Mapped[str] = mapped_column(String(36), ForeignKey("samples.id"), index=True)
    handled_by: Mapped[str] = mapped_column(String(80))
    handled_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    step: Mapped[str] = mapped_column(String(16))
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)


class CounterRow(Base):
    """The last sample number handed out in a year."""

    __tablename__ = "sample_counters"

    year: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_number: Mapped[int] = mapped_column(Integer)


class Database:
    def __init__(self, path: str) -> None:
        """Open SQLite at `path`, or in memory when `path` is empty."""
        if path:
            self.engine = create_engine(f"sqlite:///{path}", connect_args={"check_same_thread": False})
        else:
            self.engine = create_engine(
                "sqlite://",
                connect_args={"check_same_thread": False},
                poolclass=StaticPool,
            )
        self.sessions = sessionmaker(bind=self.engine, expire_on_commit=False)
        # One connection serves every request, so every request takes this lock.
        self.lock = threading.RLock()

    def migrate(self) -> None:
        """Bring the schema to the latest Alembic revision."""
        cfg = Config(str(ROOT / "alembic.ini"))
        cfg.set_main_option("script_location", str(ROOT / "migrations"))
        with self.engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")
