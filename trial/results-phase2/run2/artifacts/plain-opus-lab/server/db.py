"""Database: the SQLAlchemy tables, the engine and the Alembic migration runner."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent


class Base(DeclarativeBase):
    pass


class Sample(Base):
    __tablename__ = "samples"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    number: Mapped[str] = mapped_column(String(20), unique=True)
    year: Mapped[int] = mapped_column(Integer, index=True)
    seq: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(10))
    collected_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    location: Mapped[str] = mapped_column(String(60))
    temperature: Mapped[float] = mapped_column(Float)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    handling_count: Mapped[int] = mapped_column(Integer, default=0)


class Handling(Base):
    __tablename__ = "handlings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    seq: Mapped[int] = mapped_column(Integer, index=True)
    sample_id: Mapped[str] = mapped_column(String(36), ForeignKey("samples.id"), index=True)
    handled_by: Mapped[str] = mapped_column(String(80), index=True)
    handled_at: Mapped[datetime] = mapped_column(DateTime)
    step: Mapped[str] = mapped_column(String(20))
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)


def make_engine(path: str | None) -> Engine:
    if path:
        return create_engine(
            f"sqlite:///{path}", connect_args={"check_same_thread": False}
        )
    return create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )


def migrate(engine: Engine) -> None:
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")


class Database:
    """Hands out sessions; one at a time, since SQLite has a single writer."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self.factory = sessionmaker(bind=engine, expire_on_commit=False)
        # A plain Lock: FastAPI may enter and leave this dependency on different threads.
        self.lock = threading.Lock()

    def session(self) -> Iterator[Session]:
        with self.lock, self.factory() as session:
            yield session
