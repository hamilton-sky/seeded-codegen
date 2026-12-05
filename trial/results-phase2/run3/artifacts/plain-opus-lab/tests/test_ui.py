from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server.app import DIST, create_app
from server.db import make_engine


def test_file_database_migrates_twice(tmp_path: Path) -> None:
    path = str(tmp_path / "lab.db")
    for _ in range(2):
        with TestClient(create_app(make_engine(path))) as client:
            body = {
                "kind": "soil",
                "collectedAt": "2026-11-30T14:05:00Z",
                "location": "Shelf 3",
                "temperature": 4.5,
            }
            assert client.post("/samples", json=body).status_code == 201
    with TestClient(create_app(make_engine(path))) as client:
        assert client.get("/samples").json()["total"] == 2


def test_main_module_imports() -> None:
    from server import main

    assert callable(main.main)


@pytest.mark.skipif(not (DIST / "index.html").is_file(), reason="UI not built")
def test_ui_routes_serve_index() -> None:
    with TestClient(create_app(make_engine(""))) as client:
        for path in ("/ui/", "/ui/samples", "/ui/samples/new", "/ui/handlings/abc"):
            res = client.get(path)
            assert res.status_code == 200, path
            assert '<div id="root">' in res.text
        assert client.get("/ui/missing.js").status_code == 404
        assert client.get("/nope").json() == {"error": "Not found"}
