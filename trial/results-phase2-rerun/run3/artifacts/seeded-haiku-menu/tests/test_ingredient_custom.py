"""Hand-written tests for Ingredient's hooks (beforeCreate, beforeUpdate, afterUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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


def test_hooks_loaded(client: TestClient) -> None:
    "Ingredient: the app starts with its hooks loaded"
    assert client.get("/ingredients").status_code == 200


def test_price_in_whole_cents(client: TestClient) -> None:
    r = client.post("/ingredients", json={"name": "Saffron cents", "unit": "kg", "costPerUnit": 1.234})
    assert r.status_code == 400


def test_price_change_reaches_dish_lines(client: TestClient) -> None:
    milk = client.post("/ingredients", json={"name": "Milk reprice", "unit": "l", "costPerUnit": 3}).json()["id"]
    dish = client.post("/dishes", json={"name": "Latte reprice", "section": "drink", "price": 10}).json()["id"]
    line = client.post("/dish-lines", json={"quantity": 2, "dishId": dish, "ingredientId": milk}).json()["id"]
    assert client.get(f"/dish-lines/{line}").json()["lineCost"] == 6
    assert client.patch(f"/ingredients/{milk}", json={"costPerUnit": 4}).status_code == 200
    assert client.get(f"/dish-lines/{line}").json()["lineCost"] == 8
    assert client.get(f"/dishes/{dish}").json()["margin"] == 20
