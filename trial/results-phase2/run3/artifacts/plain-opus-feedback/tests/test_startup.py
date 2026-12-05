from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

import server.main
from server.app import create_app
from server.db import make_engine


def test_main_has_entry_point() -> None:
    assert callable(server.main.main)


def test_file_database_persists_and_remigrates(tmp_path: Path) -> None:
    db = str(tmp_path / "inbox.db")
    with TestClient(create_app(make_engine(db))) as c:
        assert c.post("/topics", json={"name": "late driver"}).status_code == 201
    with TestClient(create_app(make_engine(db))) as c:
        assert [t["name"] for t in c.get("/topics").json()] == ["late driver"]
