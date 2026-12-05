from alembic import context

# server/db.py passes the open connection in config.attributes, so the
# migrations run on the same database the app uses (including in memory).
connection = context.config.attributes.get("connection")
if connection is None:
    raise RuntimeError("run the migrations through server/db.py, which provides a connection")

context.configure(connection=connection)
with context.begin_transaction():
    context.run_migrations()
