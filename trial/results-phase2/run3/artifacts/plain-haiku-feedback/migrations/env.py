"""Alembic environment. The app passes its own connection in (see server/db.py)."""

from alembic import context

connection = context.config.attributes.get("connection")
if connection is None:
    raise RuntimeError("run the migrations through server.db.migrate")

context.configure(connection=connection)
with context.begin_transaction():
    context.run_migrations()
