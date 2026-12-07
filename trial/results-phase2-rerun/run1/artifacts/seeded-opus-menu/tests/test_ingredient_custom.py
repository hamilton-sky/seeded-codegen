"""Hand-written tests for Ingredient's hooks (beforeCreate, beforeUpdate, afterUpdate)."""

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
    "Ingredient: the app starts with its hooks loaded"
    assert client.get("/ingredients").status_code == 200


def test_cost_cents(client: TestClient) -> None:
    "Ingredient: a cost with three decimals is refused, on create and on change"
    assert client.post("/ingredients", json={"name": "Pepper", "unit": "kg", "costPerUnit": 1.005}).status_code == 400
    ing = client.post("/ingredients", json={"name": "Pepper", "unit": "kg", "costPerUnit": 1.5}).json()["id"]
    assert client.patch(f"/ingredients/{ing}", json={"costPerUnit": 2.001}).status_code == 400


def test_price_change_reaches_dishes(client: TestClient) -> None:
    "Ingredient: a new price shows at once in every line and dish that uses it; an ingredient in use stays"
    ing = client.post("/ingredients", json={"name": "Butter", "unit": "kg", "costPerUnit": 10}).json()["id"]
    dish = client.post("/dishes", json={"name": "Croissant", "section": "dessert", "price": 20}).json()["id"]
    line = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.125}).json()
    assert client.get(f"/dishes/{dish}").json()["margin"] == 93.75
    assert client.patch(f"/ingredients/{ing}", json={"costPerUnit": 120}).status_code == 200
    assert client.get(f"/dish-lines/{line['id']}").json()["lineCost"] == 15
    d = client.get(f"/dishes/{dish}").json()
    assert d["cost"] == 15 and d["margin"] == 25 and d["lowMargin"] is True
    assert client.delete(f"/ingredients/{ing}").status_code == 409
