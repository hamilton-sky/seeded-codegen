"""Hand-written tests for Dish's hooks (beforeCreate, beforeUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: cost, margin, lowMargin): pin here what your hooks do.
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


def _dish(client: TestClient, price: float) -> dict[str, Any]:
    r = client.post("/dishes", json={"name": _name("dish"), "section": "main", "price": price})
    assert r.status_code == 201, r.text
    body: dict[str, Any] = r.json()
    return body


def test_hooks_loaded(client: TestClient) -> None:
    "Dish: the app starts with its hooks loaded"
    assert client.get("/dishes").status_code == 200


def test_low_margin_publish_is_refused(client: TestClient) -> None:
    "Dish: a dish below the 65% floor cannot be put on the menu"
    ing = _ingredient(client, 2.5)
    dish = _dish(client, 10)
    r = client.post("/dish-lines", json={"quantity": 2, "ingredientId": ing["id"], "dishId": dish["id"]})
    assert r.status_code == 201, r.text
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 5 and got["margin"] == 50 and got["lowMargin"] is True
    r = client.post(f"/dishes/{dish['id']}/publish")
    assert r.status_code == 409
    assert client.get(f"/dishes/{dish['id']}").json()["status"] == "draft"


def test_publish_with_good_margin(client: TestClient) -> None:
    "Dish: a dish at or above the floor goes on the menu"
    ing = _ingredient(client, 1.0)
    dish = _dish(client, 10)
    assert client.post("/dish-lines", json={"quantity": 2, "ingredientId": ing["id"], "dishId": dish["id"]}).status_code == 201
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["cost"] == 2 and got["margin"] == 80 and got["lowMargin"] is False
    r = client.post(f"/dishes/{dish['id']}/publish")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "on-menu"


def test_price_change_updates_margin(client: TestClient) -> None:
    "Dish: a new price moves the margin straight away"
    ing = _ingredient(client, 2.0)
    dish = _dish(client, 10)
    assert client.post("/dish-lines", json={"quantity": 1, "ingredientId": ing["id"], "dishId": dish["id"]}).status_code == 201
    r = client.patch(f"/dishes/{dish['id']}", json={"price": 20})
    assert r.status_code == 200, r.text
    got = client.get(f"/dishes/{dish['id']}").json()
    assert got["margin"] == 90


def test_dish_on_menu_cannot_be_deleted(client: TestClient) -> None:
    "Dish: a dish on the menu is refused on delete"
    ing = _ingredient(client, 1.0)
    dish = _dish(client, 10)
    assert client.post("/dish-lines", json={"quantity": 1, "ingredientId": ing["id"], "dishId": dish["id"]}).status_code == 201
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 200
    assert client.delete(f"/dishes/{dish['id']}").status_code == 409


def test_price_with_three_decimals_is_refused(client: TestClient) -> None:
    "Dish: a price with more than two decimals is refused"
    r = client.post("/dishes", json={"name": _name("dish"), "section": "main", "price": 10.005})
    assert r.status_code == 400
