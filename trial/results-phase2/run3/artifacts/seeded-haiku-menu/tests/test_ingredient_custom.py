"""Hand-written tests for Ingredient's hooks (beforeCreate, beforeUpdate, afterUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable,
because hookSets is absent): pin here what your hooks do.
"""

import uuid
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


def _name(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex}"


def test_hooks_loaded(client: TestClient) -> None:
    "Ingredient: the app starts with its hooks loaded"
    assert client.get("/ingredients").status_code == 200


def test_cost_with_three_decimals_is_refused(client: TestClient) -> None:
    "Ingredient: a cost with more than two decimals is refused"
    r = client.post("/ingredients", json={"name": _name("ing"), "unit": "kg", "costPerUnit": 1.234})
    assert r.status_code == 400


def test_price_change_reprices_dishes(client: TestClient) -> None:
    "Ingredient: a new price updates the cost and margin of every dish that uses it"
    ing = client.post("/ingredients", json={"name": _name("ing"), "unit": "kg", "costPerUnit": 2.0}).json()
    dish = client.post("/dishes", json={"name": _name("dish"), "section": "main", "price": 10}).json()
    line = client.post("/dish-lines", json={"quantity": 2, "ingredientId": ing["id"], "dishId": dish["id"]})
    assert line.status_code == 201, line.text
    r = client.patch(f"/ingredients/{ing['id']}", json={"costPerUnit": 3.0})
    assert r.status_code == 200, r.text
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 6 and got["margin"] == 40 and got["lowMargin"] is True
