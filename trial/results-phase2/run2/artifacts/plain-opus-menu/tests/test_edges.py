from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    (tmp_path / "index.html").write_text("<html>app</html>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "a.js").write_text("x")
    return TestClient(create_app(web_dir=tmp_path))


def test_main_and_file_database(tmp_path: Path) -> None:
    import server.main
    from server.db import make_engine

    assert callable(server.main.main)
    db = str(tmp_path / "menu.db")
    c = TestClient(create_app(make_engine(db)))
    assert c.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1}).status_code == 201
    again = TestClient(create_app(make_engine(db)))
    assert again.get("/ingredients").json()[0]["name"] == "Salt"


def test_ui_serving(client: TestClient) -> None:
    assert client.get("/ui/dishes/abc/edit").text == "<html>app</html>"
    assert client.get("/ui/").text == "<html>app</html>"
    assert client.get("/ui/assets/a.js").text == "x"
    assert client.get("/ui/assets/nope.js").status_code == 404


def test_errors_are_json(client: TestClient) -> None:
    r = client.post("/dishes", content=b"nope", headers={"content-type": "application/json"})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/dishes", json={"name": "x", "section": "main", "price": 1.001})
    assert r.status_code == 400 and "decimals" in r.json()["error"]
    assert client.get("/dishes?price.gte=abc").status_code == 400
    r = client.get("/whatever")
    assert r.status_code == 404 and "error" in r.json()
    d = client.post("/dishes", json={"name": "Soup", "section": "starter", "price": 6}).json()
    assert client.patch(f"/dishes/{d['id']}", json={"name": None}).status_code == 400
    assert client.patch(f"/dishes/{d['id']}", json={"price": 7.5, "status": "on-menu"}).json() == {
        **d,
        "price": 7.5,
    }
    assert client.post(f"/dishes/{d['id']}/retire").status_code == 409
    assert client.post(f"/dishes/{d['id']}/rework").status_code == 409
    assert client.post("/dishes/nope/publish").status_code == 404


def test_filters(client: TestClient) -> None:
    ing = client.post("/ingredients", json={"name": "Lamb", "unit": "kg", "costPerUnit": 18.5}).json()
    d = client.post("/dishes", json={"name": "Lamb shank", "section": "main", "price": 24}).json()
    line = client.post(
        "/dish-lines", json={"dishId": d["id"], "ingredientId": ing["id"], "quantity": 0.35}
    ).json()
    assert line["lineCost"] == 6.48  # 6.475 rounds up
    got = client.get("/dishes?q=LAMB&margin.gte=70&section=main").json()
    assert [x["margin"] for x in got] == [73.0]
    assert client.get("/dishes?margin.lt=73").json() == []
    assert client.get("/dishes?price.gte=24&price.lte=24").json()[0]["id"] == d["id"]
    assert client.get("/dishes?status=on-menu").json() == []
    assert client.get("/dishes?section=lunch").status_code == 400
    assert len(client.get(f"/dish-lines?ingredientId={ing['id']}").json()) == 1
    assert client.get("/ingredients?unit=l").json() == []
    assert client.get("/ingredients?q=amb").json()[0]["id"] == ing["id"]
