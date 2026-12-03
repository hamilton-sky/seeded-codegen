"""Alembic environment. server/db.py passes in the live connection; the CLI falls back to alembic.ini's URL."""

from alembic import context
from sqlalchemy import Connection, create_engine, pool

config = context.config


def run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=None, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


shared = config.attributes.get("connection")
if shared is not None:
    run_migrations(shared)
else:
    engine = create_engine(config.get_main_option("sqlalchemy.url") or "sqlite://", poolclass=pool.NullPool)
    with engine.connect() as connection:
        run_migrations(connection)
