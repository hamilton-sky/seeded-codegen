from __future__ import annotations

import os

from alembic import context
from sqlalchemy import create_engine

from server.db import Base

config = context.config
target_metadata = Base.metadata

connection = config.attributes.get("connection")

if connection is not None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()
else:
    url = config.get_main_option("sqlalchemy.url") or "sqlite:///" + os.environ.get(
        "SQLITE_PATH", "app.db"
    )
    engine = create_engine(url)
    with engine.begin() as conn:
        context.configure(connection=conn, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()
