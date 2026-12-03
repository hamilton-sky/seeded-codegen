"""Database engine, sessions and migrations."""

import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from fastapi import Request
from sqlalchemy import Engine, create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from server.models import Base

ROOT = Path(__file__).resolve().parent.parent

# SQLite is embedded; serialising requests keeps the single connection safe.
# A plain Lock (not RLock): FastAPI may run a dependency's setup and teardown on different threads.
_lock = threading.Lock()


def make_engine(path: str | None = None) -> Engine:
    if path:
        engine = create_engine(f"sqlite:///{path}", connect_args={"check_same_thread": False})
    else:
        engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_conn: Any, _record: Any) -> None:
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def migrate(engine: Engine) -> None:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")


def get_session(request: Request) -> Iterator[Session]:
    factory: sessionmaker[Session] = request.app.state.sessions
    with _lock, factory() as session:
        yield session


def next_seq(db: Session, model: type[Base]) -> int:
    col = model.__table__.c.seq
    current = db.scalar(select(func.max(col)))
    return int(current or 0) + 1
