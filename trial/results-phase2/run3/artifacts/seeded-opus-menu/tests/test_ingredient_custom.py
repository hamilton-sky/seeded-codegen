"""Hand-written tests for Ingredient's hooks."""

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
    r = client.post("/ingredients", json={"name": "Odd", "unit": "l", "costPerUnit": 1.005})
    assert r.status_code == 400


def test_price_change_reaches_dishes(client: TestClient) -> None:
    ing = client.post("/ingredients", json={"name": "Cream P", "unit": "l", "costPerUnit": 2}).json()
    dish = client.post("/dishes", json={"name": "Mousse P", "section": "dessert", "price": 10}).json()
    client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": ing["id"], "quantity": 1})
    assert client.get(f"/dishes/{dish['id']}").json()["margin"] == 80
    assert client.patch(f"/ingredients/{ing['id']}", json={"costPerUnit": 6}).status_code == 200
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 6 and d["margin"] == 40 and d["lowMargin"] is True
    assert client.delete(f"/ingredients/{ing['id']}").status_code == 409
