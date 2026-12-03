from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from server.static import mount_ui


def test_app_serves_built_ui_when_present() -> None:
    from server.app import create_app
    from server.db import make_engine
    from server.static import DIST

    c = TestClient(create_app(make_engine()))
    assert c.get("/", follow_redirects=False).headers["location"] == "/ui/"
    if (DIST / "index.html").is_file():
        r = c.get("/ui/shipments/xyz/edit")
        assert r.status_code == 200 and '<div id="root">' in r.text


def test_serves_files_and_index_for_routes(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "app.js").write_text("console.log(1)")
    app = FastAPI()
    mount_ui(app, tmp_path)
    c = TestClient(app)
    assert c.get("/ui/").text == "<html>app</html>"
    assert c.get("/ui/trucks/new").text == "<html>app</html>"
    assert c.get("/ui/shipments/abc/edit").headers["content-type"].startswith("text/html")
    assert c.get("/ui/assets/app.js").text == "console.log(1)"
    assert c.get("/ui/assets/missing.js").status_code == 404
