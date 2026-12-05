from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, create_engine
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parent.parent


def make_engine(sqlite_path: str | None) -> Engine:
    if sqlite_path:
        return create_engine(f"sqlite:///{sqlite_path}", connect_args={"check_same_thread": False})
    return create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})


def migrate(engine: Engine) -> None:
    cfg = Config()
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
