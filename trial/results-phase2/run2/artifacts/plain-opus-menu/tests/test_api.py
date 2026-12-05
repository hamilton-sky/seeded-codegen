from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app())


def make_ing(c: TestClient, name: str, cost: float, unit: str = "kg") -> dict[str, Any]:
    r = c.post("/ingredients", json={"name": name, "unit": unit, "costPerUnit": cost})
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def make_dish(c: TestClient, name: str, price: float) -> dict[str, Any]:
    r = c.post("/dishes", json={"name": name, "section": "main", "price": price, "status": "on-menu"})
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


def test_redirect(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_ingredient_validation(client: TestClient) -> None:
    for body in [
        {},
        {"name": "x", "unit": "g", "costPerUnit": 1},
        {"name": "x", "unit": "kg", "costPerUnit": 0},
        {"name": "x", "unit": "kg", "costPerUnit": 1000.01},
        {"name": "x", "unit": "kg", "costPerUnit": 1.234},
        {"name": "x", "unit": "kg", "costPerUnit": "1"},
        {"name": "", "unit": "kg", "costPerUnit": 1},
    ]:
        r = client.post("/ingredients", json=body)
        assert r.status_code == 400, body
        assert "error" in r.json()
    make_ing(client, "Flour", 1.2)
    assert client.post("/ingredients", json={"name": "Flour", "unit": "kg", "costPerUnit": 1}).status_code == 409
    assert client.get("/ingredients/nope").status_code == 404
    assert client.get("/ingredients?q=flo").json()[0]["costPerUnit"] == 1.2


def test_costing_and_moves(client: TestClient) -> None:
    beef = make_ing(client, "Beef", 20)
    dish = make_dish(client, "Steak", 30)
    assert dish["status"] == "draft"
    assert dish["margin"] == 100 and dish["cost"] == 0 and dish["lineCount"] == 0
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 409

    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": beef["id"], "quantity": 0.125})
    assert r.status_code == 201
    line = r.json()
    assert line["lineCost"] == 2.5
    dup = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": beef["id"], "quantity": 1})
    assert dup.status_code == 409
    bad = client.post("/dish-lines", json={"dishId": "nope", "ingredientId": beef["id"], "quantity": 1})
    assert bad.status_code == 400

    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 2.5 and d["margin"] == 91.67 and d["lowMargin"] is False

    client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 200})
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 25 and d["margin"] == 16.67 and d["lowMargin"] is True
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 409
    assert len(client.get("/dishes?lowMargin=true").json()) == 1
    assert len(client.get("/dishes?margin.gte=20").json()) == 0

    client.patch(f"/ingredients/{beef['id']}", json={"costPerUnit": 20})
    r = client.post(f"/dishes/{dish['id']}/publish")
    assert r.status_code == 200 and r.json()["status"] == "on-menu"
    assert client.patch(f"/dish-lines/{line['id']}", json={"quantity": 1}).status_code == 409
    assert client.delete(f"/dishes/{dish['id']}").status_code == 409
    assert client.delete(f"/ingredients/{beef['id']}").status_code == 409
    assert client.post(f"/dishes/{dish['id']}/retire").json()["status"] == "retired"
    assert client.post(f"/dishes/{dish['id']}/rework").json()["status"] == "draft"
    assert len(client.get(f"/dishes/{dish['id']}/dish-lines").json()) == 1
    assert client.delete(f"/dishes/{dish['id']}").status_code == 204
    assert client.get(f"/dish-lines/{line['id']}").status_code == 404
    assert client.delete(f"/ingredients/{beef['id']}").status_code == 204
    assert client.get("/dishes/nope/dish-lines").status_code == 404
