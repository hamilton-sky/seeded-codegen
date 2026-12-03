from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from server.app import create_app
from server.database import make_engine, migrate


def test_file_database_keeps_rows(tmp_path: Path) -> None:
    path = str(tmp_path / "registrar.db")
    engine = make_engine(path)
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        r = c.post("/students", json={"fullName": "Ada Park", "email": "ada@x.edu", "year": 1})
        assert r.status_code == 201
    engine.dispose()

    again = make_engine(path)
    migrate(again)  # already at the latest schema: nothing to do
    with TestClient(create_app(again)) as c:
        assert [s["email"] for s in c.get("/students").json()] == ["ada@x.edu"]
    again.dispose()
