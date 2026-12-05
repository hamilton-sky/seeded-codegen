from typing import Any

from alembic import context
from sqlalchemy import Connection, engine_from_config, pool


def _configure(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=None, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # server/db.py passes an open connection in; the CLI falls back to the URL in alembic.ini.
    supplied: Any = context.config.attributes.get("connection")
    if supplied is not None:
        _configure(supplied)
        return
    engine = engine_from_config(
        context.config.get_section(context.config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with engine.connect() as connection:
        _configure(connection)


run_migrations_online()
