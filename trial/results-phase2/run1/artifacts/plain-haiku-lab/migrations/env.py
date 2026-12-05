from alembic import context
from sqlalchemy import Connection, engine_from_config, pool

config = context.config


def _run(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=None, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise RuntimeError("offline migrations are not supported; the app migrates on start")

existing = config.attributes.get("connection")
if existing is not None:
    # The server passes in its own connection (needed for the in-memory database).
    _run(existing)
else:
    engine = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with engine.connect() as connection:
        _run(connection)
