from alembic import context

config = context.config


def run_migrations_online() -> None:
    # server/db.py passes the open connection in; the URL is never used.
    connection = config.attributes.get("connection")
    if connection is None:
        raise RuntimeError("run migrations through server.db.migrate")
    context.configure(connection=connection, target_metadata=None, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


run_migrations_online()
