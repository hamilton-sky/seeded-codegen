"""Request dependencies.

Everything runs on the event loop (async handlers, async dependency), so the
single SQLite connection is never used by two threads at once.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from server.db import Database


async def get_session(request: Request) -> AsyncIterator[Session]:
    db: Database = request.app.state.db
    with db.factory() as session:
        yield session


SessionDep = Annotated[Session, Depends(get_session)]
