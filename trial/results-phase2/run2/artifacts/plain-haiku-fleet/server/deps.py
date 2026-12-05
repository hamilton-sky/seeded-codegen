"""Per-request database session. One lock serialises requests on the shared SQLite connection."""

from collections.abc import Iterator
from typing import Annotated, Any

from fastapi import Depends, Request
from sqlalchemy.orm import Session


def get_session(request: Request) -> Iterator[Session]:
    state: Any = request.app.state
    with state.lock:
        session: Session = state.sessions()
        try:
            yield session
            session.commit()
        except BaseException:
            session.rollback()
            raise
        finally:
            session.close()


DB = Annotated[Session, Depends(get_session)]
