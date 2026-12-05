from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import make_engine, migrate


@pytest.fixture
def client() -> Iterator[TestClient]:
    engine = make_engine()
    migrate(engine)
    with TestClient(create_app(engine)) as c:
        yield c


def ing(c: TestClient, name: str, cost: float, unit: str = "kg") -> dict[str, Any]:
    r = c.post("/ingredients", json={"name": name, "unit": unit, "costPerUnit": cost})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def dish(c: TestClient, name: str, price: float, section: str = "main") -> dict[str, Any]:
    r = c.post("/dishes", json={"name": name, "section": section, "price": price, "status": "on-menu"})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_root_redirects(client: TestClient) -> None:
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert r.headers["location"] == "/ui/"


def test_ingredient_validation(client: TestClient) -> None:
    for body in [
        {"name": "x", "unit": "kg"},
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
    ing(client, "Butter", 1000)
    assert client.post("/ingredients", json={"name": "Butter", "unit": "kg", "costPerUnit": 2}).status_code == 409
    assert client.get("/ingredients/nope").status_code == 404
    assert client.get("/ingredients/nope").json()["error"]


def test_costing_and_moves(client: TestClient) -> None:
    flour = ing(client, "Flour", 2.4)
    cream = ing(client, "Cream", 6.1, "l")
    d = dish(client, "Tart", 9.0, "dessert")
    assert d["status"] == "draft"
    assert d["cost"] == 0 and d["margin"] == 100 and d["lineCount"] == 0 and d["lowMargin"] is False
    assert client.post(f"/dishes/{d['id']}/publish").status_code == 409

    r = client.post("/dish-lines", json={"dishId": d["id"], "ingredientId": flour["id"], "quantity": 0.125})
    assert r.status_code == 201
    assert r.json()["lineCost"] == 0.3
    r = client.post("/dish-lines", json={"dishId": d["id"], "ingredientId": flour["id"], "quantity": 1})
    assert r.status_code == 409
    r = client.post("/dish-lines", json={"dishId": "nope", "ingredientId": flour["id"], "quantity": 1})
    assert r.status_code == 400
    r = client.post("/dish-lines", json={"dishId": d["id"], "ingredientId": cream["id"], "quantity": 0.2})
    assert r.status_code == 201
    line_id = r.json()["id"]

    d = client.get(f"/dishes/{d['id']}").json()
    assert d["cost"] == 1.52 and d["lineCount"] == 2
    assert d["margin"] == 83.11

    assert client.patch(f"/ingredients/{cream['id']}", json={"costPerUnit": 30}).status_code == 200
    d = client.get(f"/dishes/{d['id']}").json()
    assert d["cost"] == 6.3 and d["lowMargin"] is True
    assert client.post(f"/dishes/{d['id']}/publish").status_code == 409
    assert len(client.get("/dishes", params={"lowMargin": "true"}).json()) == 1

    client.patch(f"/ingredients/{cream['id']}", json={"costPerUnit": 6.1})
    r = client.post(f"/dishes/{d['id']}/publish")
    assert r.status_code == 200 and r.json()["status"] == "on-menu"
    assert client.patch(f"/dish-lines/{line_id}", json={"quantity": 1}).status_code == 409
    assert client.delete(f"/dishes/{d['id']}").status_code == 409
    assert client.delete(f"/ingredients/{flour['id']}").status_code == 409
    assert client.post(f"/dishes/{d['id']}/retire").json()["status"] == "retired"
    assert client.post(f"/dishes/{d['id']}/rework").json()["status"] == "draft"

    assert len(client.get(f"/dishes/{d['id']}/dish-lines").json()) == 2
    assert client.get("/dishes/nope/dish-lines").status_code == 404
    assert len(client.get("/dishes", params={"q": "TART", "margin.gte": 80, "price.lte": 9}).json()) == 1
    assert client.get("/dishes", params={"margin.lt": 80}).json() == []

    r = client.delete(f"/dishes/{d['id']}")
    assert r.status_code == 204 and r.content == b""
    assert client.get("/dish-lines").json() == []
    assert client.delete(f"/ingredients/{flour['id']}").status_code == 204
