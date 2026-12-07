"""Hand-written tests for DishLine's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: lineCost): pin here what your hooks do.
"""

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


def ingredient(client: TestClient, name: str, cost: float) -> str:
    r = client.post("/ingredients", json={"name": name, "unit": "kg", "costPerUnit": cost})
    assert r.status_code == 201
    return r.json()["id"]


def dish(client: TestClient, name: str, price: float) -> str:
    r = client.post("/dishes", json={"name": name, "section": "main", "price": price})
    assert r.status_code == 201
    return r.json()["id"]


def test_hooks_loaded(client: TestClient) -> None:
    "DishLine: the app starts with its hooks loaded"
    assert client.get("/dish-lines").status_code == 200


def test_line_cost_and_name_are_settled(client: TestClient) -> None:
    flour = ingredient(client, "Flour line", 4)
    cake = dish(client, "Cake line", 10)
    r = client.post("/dish-lines", json={"quantity": 0.5, "dishId": cake, "ingredientId": flour})
    assert r.status_code == 201
    body = r.json()
    assert body["lineCost"] == 2
    assert body["ingredientName"] == "Flour line"
    assert client.get(f"/dishes/{cake}").json()["margin"] == 80


def test_quantity_at_most_three_decimals(client: TestClient) -> None:
    flour = ingredient(client, "Flour decimals", 4)
    cake = dish(client, "Cake decimals", 10)
    r = client.post("/dish-lines", json={"quantity": 0.1234, "dishId": cake, "ingredientId": flour})
    assert r.status_code == 400


def test_unknown_dish_or_ingredient_is_400(client: TestClient) -> None:
    r = client.post("/dish-lines", json={"quantity": 1, "dishId": "nope", "ingredientId": "nope"})
    assert r.status_code == 400


def test_deleting_a_line_updates_the_margin(client: TestClient) -> None:
    eggs = ingredient(client, "Eggs line", 4)
    tart = dish(client, "Tart line", 10)
    r = client.post("/dish-lines", json={"quantity": 1, "dishId": tart, "ingredientId": eggs})
    assert client.get(f"/dishes/{tart}").json()["margin"] == 60
    assert client.delete(f"/dish-lines/{r.json()['id']}").status_code == 204
    assert client.get(f"/dishes/{tart}").json()["margin"] == 100
