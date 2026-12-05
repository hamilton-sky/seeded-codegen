from alembic import context

# The connection is handed in by server.db.migrate, so the in-memory database
# that the app then uses is the same one the migrations ran on.
connection = context.config.attributes["connection"]

context.configure(connection=connection, target_metadata=None, render_as_batch=True)
with context.begin_transaction():
    context.run_migrations()
