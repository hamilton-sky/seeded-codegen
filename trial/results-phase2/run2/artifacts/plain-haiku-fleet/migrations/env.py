from alembic import context

config = context.config
connection = config.attributes.get("connection")

if connection is None:
    raise RuntimeError("migrations run through server.db.migrate, which passes a connection")

context.configure(connection=connection, render_as_batch=True)
with context.begin_transaction():
    context.run_migrations()
