"""Hand-written tests for DishLine's hooks."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_hooks_loaded(client: TestClient) -> None:
    "DishLine: the app starts with its hooks loaded"
    assert client.get("/dish-lines").status_code == 200


def test_line_cost_and_rules(client: TestClient) -> None:
    ing = client.post("/ingredients", json={"name": "Butter L", "unit": "kg", "costPerUnit": 9.99}).json()
    dish = client.post("/dishes", json={"name": "Tart L", "section": "dessert", "price": 6}).json()
    body = {"dishId": dish["id"], "ingredientId": ing["id"], "quantity": 0.125}
    r = client.post("/dish-lines", json=body)
    assert r.status_code == 201 and r.json()["lineCost"] == 1.25
    line = r.json()
    assert client.post("/dish-lines", json=body).status_code == 409
    assert client.post("/dish-lines", json={**body, "quantity": 0.1234}).status_code == 400
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 1.25 and d["margin"] == 79.17 and d["lineCount"] == 1
    r = client.patch(f"/dish-lines/{line['id']}", json={"quantity": 0.5})
    assert r.status_code == 200 and r.json()["lineCost"] == 5
    assert client.get(f"/dishes/{dish['id']}").json()["lowMargin"] is True
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 204
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 0 and d["margin"] == 100


def test_locked_on_menu(client: TestClient) -> None:
    a = client.post("/ingredients", json={"name": "Salt M", "unit": "kg", "costPerUnit": 1}).json()
    b = client.post("/ingredients", json={"name": "Pepper M", "unit": "kg", "costPerUnit": 1}).json()
    dish = client.post("/dishes", json={"name": "Fries M", "section": "main", "price": 5}).json()
    client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": a["id"], "quantity": 0.1})
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 200
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": b["id"], "quantity": 0.1})
    assert r.status_code == 409
