"""Hand-written tests for Dish's hooks and the publish effect."""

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
    "Dish: the app starts with its hooks loaded"
    assert client.get("/dishes").status_code == 200


def test_empty_dish_margin_100(client: TestClient) -> None:
    r = client.post("/dishes", json={"name": "Soup A", "section": "starter", "price": 8})
    assert r.status_code == 201
    assert r.json()["cost"] == 0 and r.json()["margin"] == 100 and r.json()["lowMargin"] is False
    assert client.post(f"/dishes/{r.json()['id']}/publish").status_code == 409


def test_price_cents(client: TestClient) -> None:
    r = client.post("/dishes", json={"name": "Soup B", "section": "starter", "price": 8.001})
    assert r.status_code == 400


def test_publish_floor_and_delete(client: TestClient) -> None:
    ing = client.post("/ingredients", json={"name": "Beef D", "unit": "kg", "costPerUnit": 20}).json()
    dish = client.post("/dishes", json={"name": "Steak D", "section": "main", "price": 10}).json()
    client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": ing["id"], "quantity": 0.25})
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 5 and d["margin"] == 50 and d["lowMargin"] is True
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 409
    r = client.patch(f"/dishes/{dish['id']}", json={"price": 20})
    assert r.status_code == 200 and r.json()["margin"] == 75 and r.json()["lowMargin"] is False
    r = client.post(f"/dishes/{dish['id']}/publish")
    assert r.status_code == 200 and r.json()["status"] == "on-menu"
    assert client.delete(f"/dishes/{dish['id']}").status_code == 409
    assert client.post(f"/dishes/{dish['id']}/rework").status_code == 200
    assert client.delete(f"/dishes/{dish['id']}").status_code == 204
