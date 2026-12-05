"""Hand-written tests for DishLine's hooks (beforeCreate, beforeUpdate, afterCreate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: lineCost): pin here what your hooks do.
"""

import uuid
from collections.abc import Iterator
from typing import Any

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


def _name(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex}"


def _ingredient(client: TestClient, cost: float) -> dict[str, Any]:
    r = client.post("/ingredients", json={"name": _name("ing"), "unit": "kg", "costPerUnit": cost})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def _dish(client: TestClient) -> dict[str, Any]:
    r = client.post("/dishes", json={"name": _name("dish"), "section": "main", "price": 10})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_hooks_loaded(client: TestClient) -> None:
    "DishLine: the app starts with its hooks loaded"
    assert client.get("/dish-lines").status_code == 200


def test_line_cost_and_dish_totals(client: TestClient) -> None:
    "DishLine: a line is priced and its dish's cost and margin follow"
    ing = _ingredient(client, 2.5)
    dish = _dish(client)
    r = client.post("/dish-lines", json={"quantity": 0.125, "ingredientId": ing["id"], "dishId": dish["id"]})
    assert r.status_code == 201, r.text
    assert r.json()["lineCost"] == 0.31
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 0.31 and got["lineCount"] == 1


def test_same_ingredient_twice_is_refused(client: TestClient) -> None:
    "DishLine: an ingredient appears once in a recipe"
    ing = _ingredient(client, 1.0)
    dish = _dish(client)
    body = {"quantity": 1, "ingredientId": ing["id"], "dishId": dish["id"]}
    assert client.post("/dish-lines", json=body).status_code == 201
    assert client.post("/dish-lines", json=body).status_code == 409


def test_quantity_with_four_decimals_is_refused(client: TestClient) -> None:
    "DishLine: a quantity with more than three decimals is refused"
    ing = _ingredient(client, 1.0)
    dish = _dish(client)
    r = client.post("/dish-lines", json={"quantity": 0.1234, "ingredientId": ing["id"], "dishId": dish["id"]})
    assert r.status_code == 400


def test_unknown_ingredient_is_refused(client: TestClient) -> None:
    "DishLine: an unknown ingredient is a 400"
    dish = _dish(client)
    r = client.post("/dish-lines", json={"quantity": 1, "ingredientId": "no-such-id", "dishId": dish["id"]})
    assert r.status_code == 400


def test_deleting_a_line_refreshes_the_dish(client: TestClient) -> None:
    "DishLine: deleting a line takes its cost out of the dish"
    ing = _ingredient(client, 2.0)
    dish = _dish(client)
    line = client.post("/dish-lines", json={"quantity": 1, "ingredientId": ing["id"], "dishId": dish["id"]}).json()
    assert client.get(f"/dishes/{dish['id']}").json()["cost"] == 2
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 204
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 0 and got["margin"] == 100
