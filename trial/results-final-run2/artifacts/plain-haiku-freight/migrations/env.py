"""Alembic environment: runs the migrations on the engine the server hands over."""

from alembic import context
from sqlalchemy import Engine, engine_from_config, pool

config = context.config


def run_migrations_online() -> None:
    engine = config.attributes.get("connection")
    if not isinstance(engine, Engine):
        engine = engine_from_config(
            config.get_section(config.config_ini_section, {}),
            prefix="sqlalchemy.",
            poolclass=pool.NullPool,
        )
    with engine.begin() as connection:
        context.configure(connection=connection, render_as_batch=True)
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
