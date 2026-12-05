import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import cast

from alembic import command
from alembic.config import Config
from fastapi import Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent

# SQLite is used from one connection at a time: every request's database work runs
# under this lock, so requests never interleave inside a transaction.
_LOCK = threading.Lock()


def make_engine(sqlite_path: str | None) -> Engine:
    """An in-memory database when no path is given, else the SQLite file at that path."""
    if sqlite_path is None:
        return create_engine(
            "sqlite://",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
    return create_engine(f"sqlite:///{sqlite_path}", connect_args={"check_same_thread": False})


def migrate(engine: Engine) -> None:
    """Bring the database to the latest Alembic revision."""
    cfg = Config()
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as connection:
        cfg.attributes["connection"] = connection
        command.upgrade(cfg, "head")


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, expire_on_commit=False)


@contextmanager
def unit_of_work(request: Request) -> Iterator[Session]:
    """One locked transaction: commits when the block returns, rolls back when it raises."""
    factory = cast(sessionmaker[Session], request.app.state.session_factory)
    with _LOCK:
        session = factory()
        try:
            yield session
            session.commit()
        except BaseException:
            session.rollback()
            raise
        finally:
            session.close()
