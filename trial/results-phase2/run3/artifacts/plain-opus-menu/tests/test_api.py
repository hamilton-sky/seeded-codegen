from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture()
def client() -> TestClient:
    engine = make_engine("")
    migrate(engine)
    return TestClient(create_app(engine))


def ingredient(c: TestClient, name: str, cost: float, unit: str = "kg") -> dict[str, Any]:
    r = c.post("/ingredients", json={"name": name, "unit": unit, "costPerUnit": cost})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def dish(c: TestClient, name: str, price: float, section: str = "main") -> dict[str, Any]:
    r = c.post("/dishes", json={"name": name, "section": section, "price": price, "status": "x"})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_ingredient_validation(client: TestClient) -> None:
    for bad in (
        {"name": "x", "unit": "kg"},
        {"name": "x", "unit": "g", "costPerUnit": 1},
        {"name": "x", "unit": "kg", "costPerUnit": 0},
        {"name": "x", "unit": "kg", "costPerUnit": 1000.01},
        {"name": "x", "unit": "kg", "costPerUnit": 1.234},
        {"name": "x", "unit": "kg", "costPerUnit": "1"},
        {"name": "", "unit": "kg", "costPerUnit": 1},
    ):
        r = client.post("/ingredients", json=bad)
        assert r.status_code == 400, bad
        assert "error" in r.json()
    ingredient(client, "Flour", 1.2)
    r = client.post("/ingredients", json={"name": "flour", "unit": "kg", "costPerUnit": 1})
    assert r.status_code == 409
    assert client.get("/ingredients/nope").status_code == 404
    assert client.get("/ingredients", params={"q": "FLO"}).json()[0]["name"] == "Flour"
    assert client.get("/ingredients", params={"unit": "l"}).json() == []


def test_costing_and_moves(client: TestClient) -> None:
    beef = ingredient(client, "Beef", 20)
    salt = ingredient(client, "Salt", 0.5)
    d = dish(client, "Steak", 24)
    assert d["status"] == "draft"
    assert d["cost"] == 0 and d["margin"] == 100 and d["lineCount"] == 0
    assert client.post(f"/dishes/{d['id']}/publish").status_code == 409

    r = client.post(
        "/dish-lines", json={"dishId": d["id"], "ingredientId": beef["id"], "quantity": 0.25}
    )
    assert r.status_code == 201
    assert r.json()["lineCost"] == 5
    r = client.post(
        "/dish-lines", json={"dishId": d["id"], "ingredientId": beef["id"], "quantity": 1}
    )
    assert r.status_code == 409
    r = client.post(
        "/dish-lines", json={"dishId": d["id"], "ingredientId": salt["id"], "quantity": 0.005}
    )
    assert r.json()["lineCost"] == 0.0  # 0.0025 rounds to 0.00
    bad = client.post(
        "/dish-lines", json={"dishId": "nope", "ingredientId": salt["id"], "quantity": 1}
    )
    assert bad.status_code == 400
    bad = client.post(
        "/dish-lines", json={"dishId": d["id"], "ingredientId": salt["id"], "quantity": 0.0001}
    )
    assert bad.status_code == 400

    got = client.get(f"/dishes/{d['id']}").json()
    assert got["cost"] == 5 and got["lineCount"] == 2
    assert got["margin"] == 79.17 and got["lowMargin"] is False

    pub = client.post(f"/dishes/{d['id']}/publish")
    assert pub.status_code == 200 and pub.json()["status"] == "on-menu"
    assert client.delete(f"/dishes/{d['id']}").status_code == 409
    assert client.delete(f"/ingredients/{beef['id']}").status_code == 409
    line = client.get(f"/dishes/{d['id']}/dish-lines").json()[0]
    assert client.patch(f"/dish-lines/{line['id']}", json={"quantity": 1}).status_code == 409

    client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 40})
    got = client.get(f"/dishes/{d['id']}").json()
    assert got["cost"] == 10 and got["lowMargin"] is True
    low = client.get("/dishes", params={"lowMargin": "true"}).json()
    assert [x["id"] for x in low] == [d["id"]]
    assert client.get("/dishes", params={"margin.gte": "60", "margin.lt": "58.34"}).json() == []
    assert len(client.get("/dishes", params={"price.gte": "24", "price.lte": "24"}).json()) == 1

    assert client.post(f"/dishes/{d['id']}/rework").json()["status"] == "draft"
    assert client.post(f"/dishes/{d['id']}/publish").status_code == 409
    assert client.post(f"/dishes/{d['id']}/retire").json()["status"] == "retired"
    assert client.post(f"/dishes/{d['id']}/rework").json()["status"] == "draft"
    assert client.delete(f"/dishes/{d['id']}").status_code == 204
    assert client.get("/dish-lines").json() == []
    assert client.get(f"/dishes/{d['id']}/dish-lines").status_code == 404
    assert client.delete(f"/ingredients/{beef['id']}").status_code == 204


def test_bad_json_and_patch(client: TestClient) -> None:
    r = client.post("/dishes", content=b"{bad", headers={"content-type": "application/json"})
    assert r.status_code == 400 and "error" in r.json()
    assert client.patch("/dishes/nope", json={}).status_code == 404
    d = dish(client, "Soup", 9.5, "starter")
    assert client.patch(f"/dishes/{d['id']}", json={"price": None}).status_code == 400
    assert client.patch(f"/dishes/{d['id']}", json={"price": 500.01}).status_code == 400
    r = client.patch(f"/dishes/{d['id']}", json={"price": 10, "status": "on-menu"})
    assert r.status_code == 200 and r.json()["status"] == "draft" and r.json()["price"] == 10
    assert client.get("/dishes", params={"q": "SOU", "section": "starter"}).json()[0]["id"] == d["id"]
    assert client.get("/dishes", params={"section": "soup"}).status_code == 400


def test_ui_is_served(client: TestClient) -> None:
    from server.app import DIST

    if not (DIST / "index.html").is_file():
        pytest.skip("UI not built")
    r = client.get("/ui/dishes/new")
    assert r.status_code == 200 and "<div id=\"root\">" in r.text
    assert client.get("/ui/assets/missing.js").status_code == 404


def test_unknown_route_is_json(client: TestClient) -> None:
    r = client.get("/nothing-here")
    assert r.status_code == 404 and r.json() == {"error": "not found"}
