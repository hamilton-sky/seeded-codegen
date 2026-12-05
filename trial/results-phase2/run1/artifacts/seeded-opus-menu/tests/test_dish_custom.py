"""Hand-written tests for Dish's hooks (beforeCreate, beforeUpdate, beforeDelete) and the publish effect."""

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


def _dish(client: TestClient, name: str, price: float = 10) -> dict:
    r = client.post("/dishes", json={"name": name, "section": "main", "price": price})
    assert r.status_code == 201, r.text
    return r.json()


def _ingredient(client: TestClient, name: str, cost: float) -> dict:
    r = client.post("/ingredients", json={"name": name, "unit": "kg", "costPerUnit": cost})
    assert r.status_code == 201, r.text
    return r.json()


def test_hooks_loaded(client: TestClient) -> None:
    "Dish: the app starts with its hooks loaded"
    assert client.get("/dishes").status_code == 200


def test_empty_dish(client: TestClient) -> None:
    "Dish: an empty recipe costs 0 and keeps 100%"
    d = _dish(client, "Empty plate")
    assert d["cost"] == 0 and d["margin"] == 100 and d["lowMargin"] is False and d["status"] == "draft"


def test_price_cents(client: TestClient) -> None:
    "Dish: a price with three decimals is refused"
    r = client.post("/dishes", json={"name": "Odd price", "section": "main", "price": 10.005})
    assert r.status_code == 400 and "error" in r.json()


def test_publish_rules(client: TestClient) -> None:
    "Dish: no publishing empty or low-margin dishes; a dish on the menu can't be deleted"
    d = _dish(client, "Steak", 12)
    assert client.post(f"/dishes/{d['id']}/publish").status_code == 409
    beef = _ingredient(client, "Beef", 40)
    r = client.post("/dish-lines", json={"dishId": d["id"], "ingredientId": beef["id"], "quantity": 0.1})
    assert r.status_code == 201
    got = client.get(f"/dishes/{d['id']}").json()
    assert got["cost"] == 4 and got["margin"] == 66.67 and got["lowMargin"] is False
    # a lower price drops the margin below the floor straight away
    low = client.patch(f"/dishes/{d['id']}", json={"price": 10}).json()
    assert low["margin"] == 60 and low["lowMargin"] is True
    r = client.post(f"/dishes/{d['id']}/publish")
    assert r.status_code == 409 and "error" in r.json()
    assert client.get(f"/dishes/{d['id']}").json()["status"] == "draft"
    client.patch(f"/dishes/{d['id']}", json={"price": 12})
    r = client.post(f"/dishes/{d['id']}/publish")
    assert r.status_code == 200 and r.json()["status"] == "on-menu"
    assert client.delete(f"/dishes/{d['id']}").status_code == 409
    assert client.post(f"/dishes/{d['id']}/rework").status_code == 200
    assert client.delete(f"/dishes/{d['id']}").status_code == 204
