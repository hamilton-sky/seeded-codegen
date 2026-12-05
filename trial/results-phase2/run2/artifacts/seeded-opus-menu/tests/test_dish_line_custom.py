"""Hand-written tests for DishLine's hooks (beforeCreate, beforeUpdate, afterCreate, afterUpdate, beforeDelete)."""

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


@pytest.fixture(scope="module")
def setup(client: TestClient) -> dict[str, str]:
    ing = client.post("/ingredients", json={"name": "Flour", "unit": "kg", "costPerUnit": 1.2}).json()["id"]
    dish = client.post("/dishes", json={"name": "Bread", "section": "starter", "price": 5}).json()["id"]
    return {"ing": ing, "dish": dish}


def test_hooks_loaded(client: TestClient) -> None:
    "DishLine: the app starts with its hooks loaded"
    assert client.get("/dish-lines").status_code == 200


def test_line_rules(client: TestClient, setup: dict[str, str]) -> None:
    "DishLine: three decimals, known parents, one line per ingredient, costs kept up to date"
    ing, dish = setup["ing"], setup["dish"]
    bad = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.1234})
    assert bad.status_code == 400
    assert client.post("/dish-lines", json={"dishId": "nope", "ingredientId": ing, "quantity": 1}).status_code == 400
    assert client.post("/dish-lines", json={"dishId": dish, "ingredientId": "nope", "quantity": 1}).status_code == 400

    r = client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 0.125})
    assert r.status_code == 201 and r.json()["lineCost"] == 0.15
    line = r.json()["id"]
    assert client.post("/dish-lines", json={"dishId": dish, "ingredientId": ing, "quantity": 1}).status_code == 409

    r = client.patch(f"/dish-lines/{line}", json={"quantity": 2})
    assert r.status_code == 200 and r.json()["lineCost"] == 2.4
    assert client.get(f"/dishes/{dish}").json()["cost"] == 2.4
    assert len(client.get(f"/dishes/{dish}/dish-lines").json()) == 1

    assert client.delete(f"/dish-lines/{line}").status_code == 204
    body = client.get(f"/dishes/{dish}").json()
    assert body["cost"] == 0 and body["margin"] == 100
