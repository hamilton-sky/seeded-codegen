from typing import Any

from alembic import context
from sqlalchemy import engine_from_config, pool

config = context.config


def run_migrations(connection: Any) -> None:
    context.configure(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


# server/db.py passes an open connection in config.attributes; the URL is only a fallback.
_connection = config.attributes.get("connection")
if _connection is not None:
    run_migrations(_connection)
else:
    _engine = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with _engine.connect() as _conn:
        run_migrations(_conn)
