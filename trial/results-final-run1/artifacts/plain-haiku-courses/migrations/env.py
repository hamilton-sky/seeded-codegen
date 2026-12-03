from __future__ import annotations

from alembic import context

from server.models import Base

config = context.config
target_metadata = Base.metadata


def run_migrations() -> None:
    # server/db.py passes in the connection it migrates; no URL is read here.
    connection = config.attributes.get("connection")
    if connection is None:
        raise RuntimeError("migrations need a connection passed in by server.db.migrate")
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()


run_migrations()
