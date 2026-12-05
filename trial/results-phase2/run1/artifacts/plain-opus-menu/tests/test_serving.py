from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import engine_from_env, make_engine, migrate


def test_ui_is_served(tmp_path: Path) -> None:
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets" / "a.js").write_text("console.log(1)")
    engine = make_engine()
    migrate(engine)
    with TestClient(create_app(engine, dist=tmp_path)) as c:
        assert c.get("/ui/").text == "<html>app</html>"
        assert c.get("/ui/dishes/abc/edit").text == "<html>app</html>"
        assert c.get("/ui/assets/a.js").text == "console.log(1)"
        missing = c.get("/ui/assets/missing.js")
        assert missing.status_code == 404 and missing.json()["error"]
        unknown = c.get("/nowhere")
        assert unknown.status_code == 404 and unknown.json()["error"]


def test_file_database_survives_restart(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SQLITE_PATH", str(tmp_path / "menu.db"))
    with TestClient(create_app(engine_from_env())) as c:
        r = c.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 0.8})
        assert r.status_code == 201
    with TestClient(create_app(engine_from_env())) as c:
        rows = c.get("/ingredients", params={"q": "sAL"}).json()
        assert [r["name"] for r in rows] == ["Salt"]
        assert rows[0]["costPerUnit"] == 0.8


def test_patch_rules(tmp_path: Path) -> None:
    engine = make_engine()
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        d = c.post("/dishes", json={"name": "Soup", "section": "starter", "price": 7}).json()
        assert c.patch(f"/dishes/{d['id']}", json={"price": None}).status_code == 400
        assert c.patch(f"/dishes/{d['id']}", json={"section": "brunch"}).status_code == 400
        r = c.patch(f"/dishes/{d['id']}", json={"price": 8.5, "status": "on-menu"})
        assert r.status_code == 200 and r.json()["price"] == 8.5 and r.json()["status"] == "draft"
        assert c.patch("/dishes/nope", json={"price": 8}).status_code == 404
        assert c.post("/dishes/nope/publish").status_code == 404
        assert c.post(f"/dishes/{d['id']}/retire").status_code == 409
        r = c.post("/dish-lines", json={"dishId": d["id"], "ingredientId": "nope", "quantity": 1})
        assert r.status_code == 400
        assert c.get("/dishes", params={"price.gte": "abc"}).status_code == 400
