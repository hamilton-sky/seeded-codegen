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


def test_cost_in_cents(client: TestClient) -> None:
    "Ingredient: a price with more than 2 decimals is a 400, on create and on update"
    r = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1.005})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1.05})
    assert r.status_code == 201
    assert client.patch(f"/ingredients/{r.json()['id']}", json={"costPerUnit": 0.001}).status_code == 400


def test_price_change_reaches_lines(client: TestClient) -> None:
    "Ingredient: a new price reaches its lines and their dish at once; one in use can't be removed"
    ing = client.post("/ingredients", json={"name": "Milk", "unit": "l", "costPerUnit": 1}).json()["id"]
    dish = client.post("/dishes", json={"name": "Latte", "section": "drink", "price": 4}).json()["id"]
    line = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.3}).json()["id"]
    assert client.patch(f"/ingredients/{ing}", json={"costPerUnit": 2}).status_code == 200
    assert client.get(f"/dish-lines/{line}").json()["lineCost"] == 0.6
    body = client.get(f"/dishes/{dish}").json()
    assert body["cost"] == 0.6 and body["margin"] == 85
    assert client.delete(f"/ingredients/{ing}").status_code == 409
