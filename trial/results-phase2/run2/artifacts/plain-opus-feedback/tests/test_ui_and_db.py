from pathlib import Path

from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


def test_ui_serves_files_and_client_routes(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>inbox</html>")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    with TestClient(create_app(dist=tmp_path)) as client:
        assert client.get("/ui/").text == "<html>inbox</html>"
        assert client.get("/ui/feedback/new").text == "<html>inbox</html>"
        assert client.get("/ui/assets/app.js").text == "console.log(1)"
        missing = client.get("/ui/assets/nope.js")
        assert missing.status_code == 404 and "error" in missing.json()
        assert client.get("/nope").json() == {"error": "Not found"}


def test_file_database_survives_restart(tmp_path: Path) -> None:
    path = str(tmp_path / "db.sqlite")
    engine = make_engine(path)
    migrate(engine)
    with TestClient(create_app(engine)) as client:
        assert client.post("/topics", json={"name": "late driver"}).status_code == 201
    engine.dispose()
    engine2 = make_engine(path)
    migrate(engine2)
    with TestClient(create_app(engine2)) as client:
        assert [t["name"] for t in client.get("/topics").json()] == ["late driver"]
    engine2.dispose()
