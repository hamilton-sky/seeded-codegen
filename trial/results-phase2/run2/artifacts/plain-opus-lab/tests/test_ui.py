from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

import server.main
from server.app import create_app
from server.db import make_engine, migrate


def test_serves_built_ui(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("console.log(1)")
    engine = make_engine(None)
    migrate(engine)
    client = TestClient(create_app(engine, dist=tmp_path))
    assert client.get("/ui/").text == "<html>app</html>"
    assert client.get("/ui/samples/new").text == "<html>app</html>"
    assert client.get("/ui/samples/abc/edit").text == "<html>app</html>"
    assert client.get("/ui/assets/a.js").text == "console.log(1)"
    missing = client.get("/ui/assets/missing.js")
    assert missing.status_code == 404 and "error" in missing.json()


def test_file_database(tmp_path: Path) -> None:
    engine = make_engine(str(tmp_path / "lab.db"))
    migrate(engine)
    migrate(engine)
    client = TestClient(create_app(engine))
    res = client.post(
        "/samples",
        json={"kind": "tissue", "collectedAt": "2026-01-02T03:04:05Z", "location": "F1", "temperature": -80.5},
    )
    assert res.status_code == 201
    assert res.json()["temperature"] == -80.5
    assert callable(server.main.main)
