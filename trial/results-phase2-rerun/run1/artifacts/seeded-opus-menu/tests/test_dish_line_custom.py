"""Hand-written tests for DishLine's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete)."""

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


def test_line_cost_and_dish_totals(client: TestClient) -> None:
    "DishLine: a line is priced to the cent and its dish follows every change"
    ing = client.post("/ingredients", json={"name": "Saffron", "unit": "kg", "costPerUnit": 9.99}).json()["id"]
    dish = client.post("/dishes", json={"name": "Paella", "section": "main", "price": 20}).json()["id"]
    r = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.125})
    assert r.status_code == 201, r.text
    line = r.json()
    assert line["lineCost"] == 1.25
    d = client.get(f"/dishes/{dish}").json()
    assert d["cost"] == 1.25 and d["margin"] == 93.75 and d["lineCount"] == 1
    r = client.patch(f"/dish-lines/{line['id']}", json={"quantity": 1})
    assert r.status_code == 200 and r.json()["lineCost"] == 9.99
    assert client.get(f"/dishes/{dish}").json()["cost"] == 9.99
    dup = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 1})
    assert dup.status_code == 409
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 204
    d = client.get(f"/dishes/{dish}").json()
    assert d["cost"] == 0 and d["margin"] == 100


def test_quantity_decimals_and_unknown_refs(client: TestClient) -> None:
    "DishLine: four decimals, an unknown dish or an unknown ingredient is a 400"
    ing = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1}).json()["id"]
    dish = client.post("/dishes", json={"name": "Chips", "section": "starter", "price": 5}).json()["id"]
    assert client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.1234}).status_code == 400
    assert client.post("/dish-lines", json={"dishId": "nope", "ingredientId": ing, "quantity": 1}).status_code == 400
    assert client.post("/dish-lines", json={"dishId": dish, "ingredientId": "nope", "quantity": 1}).status_code == 400
