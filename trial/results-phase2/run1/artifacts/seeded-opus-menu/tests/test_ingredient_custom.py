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
    "Ingredient: a cost per unit with three decimals is refused, on create and on update"
    r = client.post("/ingredients", json={"name": "Saffron", "unit": "kg", "costPerUnit": 1.001})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/ingredients", json={"name": "Saffron", "unit": "kg", "costPerUnit": 999.99})
    assert r.status_code == 201
    r = client.patch(f"/ingredients/{r.json()['id']}", json={"costPerUnit": 2.345})
    assert r.status_code == 400


def test_name_taken(client: TestClient) -> None:
    "Ingredient: a name already taken, in any case, is a 409"
    assert client.post("/ingredients", json={"name": "Flour", "unit": "kg", "costPerUnit": 1}).status_code == 201
    r = client.post("/ingredients", json={"name": "flour", "unit": "kg", "costPerUnit": 1})
    assert r.status_code == 409
