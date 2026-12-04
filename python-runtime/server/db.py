"""
Opens the app's database and brings it up to date. Copied as is into every generated Python app (server/db.py).

SQLite through SQLAlchemy, on one connection, with every request's work inside one process-wide lock and one
transaction: what the TypeScript app's PGlite is (one in-process connection, one transaction at a time), so a rule
that checks and then writes never interleaves with another request. ``SQLITE_PATH`` names the database file; unset,
the database lives in memory for as long as the process.
"""

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from sqlalchemy import URL, Connection, Engine, create_engine, event
from sqlalchemy.pool import StaticPool

#: The app's folder: server/ -> ..
APP_DIR = Path(__file__).resolve().parent.parent

#: Every database request of the process runs inside this lock, one at a time.
LOCK = threading.Lock()


def database_url(path: str | None) -> URL:
    """
    The SQLAlchemy URL of the database file at ``path``, or of an in-memory database when it is unset or empty. Built,
    not pasted into a string, so a path holding ``?``, ``#`` or ``%`` names that very file.
    """
    return URL.create("sqlite+pysqlite", database=path or None)


def _set_foreign_keys(dbapi_connection: Any, on: bool) -> None:
    """``PRAGMA foreign_keys``, which SQLite ignores inside a transaction: so outside one, then back to PEP 249 mode."""
    dbapi_connection.autocommit = True
    dbapi_connection.execute(f"PRAGMA foreign_keys = {'ON' if on else 'OFF'}")
    dbapi_connection.autocommit = False


def _on_connect(dbapi_connection: Any, _record: Any) -> None:
    """SQLite leaves foreign keys off unless every connection switches them on."""
    _set_foreign_keys(dbapi_connection, True)


def make_engine(path: str | None) -> Engine:
    """
    One connection (``StaticPool``) to the database at ``path`` (or in memory), foreign keys on, and the driver in
    PEP 249 mode (``autocommit=False``), so a read inside a transaction is part of it.
    """
    engine = create_engine(
        database_url(path),
        poolclass=StaticPool,
        connect_args={"autocommit": False, "check_same_thread": False},
    )
    event.listen(engine, "connect", _on_connect)
    return engine


def alembic_config() -> Config:
    """The app's Alembic configuration: alembic.ini and migrations/, found relative to this file."""
    config = Config(str(APP_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(APP_DIR / "migrations"))
    return config


@contextmanager
def migration_connection(engine: Engine) -> Iterator[Connection]:
    """
    A connection to migrate on, inside the lock and one transaction. Foreign keys are off while it is used (a
    migration that rebuilds a parent table must not cascade into its children's rows) and every foreign key is
    checked before the transaction commits.
    """
    with LOCK, engine.connect() as connection:
        dbapi_connection = connection.connection.driver_connection
        _set_foreign_keys(dbapi_connection, False)
        try:
            with connection.begin():
                yield connection
                broken = connection.exec_driver_sql("PRAGMA foreign_key_check").all()
                if broken:
                    raise RuntimeError(f"the migrated database has {len(broken)} rows whose parent row is missing")
        finally:
            _set_foreign_keys(dbapi_connection, True)


def migrate(engine: Engine) -> None:
    """Applies every revision in migrations/versions/ on the app's own connection (see migration_connection), then ``metadata.info["after_migrate"]``."""
    from server.tables import metadata  # here: this file is also read where the app's tables are not

    config = alembic_config()
    with migration_connection(engine) as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
        # What a schema diff cannot hold (the audit log's append-only triggers): SQL the tables module lists, safe to run on every start.
        for statement in metadata.info.get("after_migrate", []):
            connection.exec_driver_sql(statement)


class Database:
    """The app's database: ``with db.transaction() as conn:`` runs inside the lock and one transaction."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    @contextmanager
    def transaction(self) -> Iterator[Connection]:
        """One transaction, inside the process-wide lock: committed when the block ends, rolled back if it raises."""
        with LOCK, self.engine.begin() as connection:
            yield connection

    def close(self) -> None:
        """Closes the connection."""
        self.engine.dispose()


def open_db(path: str | None = None) -> Database:
    """
    The database at ``path`` (in memory when it is unset or empty), with every migration applied. Raises, naming the
    folder and the database, when the migrations cannot be applied.
    """
    engine = make_engine(path)
    try:
        migrate(engine)
    except Exception as e:
        engine.dispose()
        where = path if path else "the in-memory database"
        raise RuntimeError(f"could not apply the migrations in {APP_DIR / 'migrations'} to {where}: {e}") from e
    return Database(engine)
