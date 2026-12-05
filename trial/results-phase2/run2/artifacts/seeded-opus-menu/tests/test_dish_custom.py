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


def _ingredient(client: TestClient, name: str, cost: float) -> str:
    r = client.post("/ingredients", json={"name": name, "unit": "kg", "costPerUnit": cost})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _dish(client: TestClient, name: str, price: float) -> str:
    r = client.post("/dishes", json={"name": name, "section": "main", "price": price})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_hooks_loaded(client: TestClient) -> None:
    "Dish: the app starts with its hooks loaded"
    assert client.get("/dishes").status_code == 200


def test_new_dish_costs_nothing(client: TestClient) -> None:
    "Dish: an empty recipe costs 0 and keeps a margin of 100"
    body = client.get(f"/dishes/{_dish(client, 'Empty plate', 10)}").json()
    assert body["cost"] == 0 and body["margin"] == 100 and body["lowMargin"] is False


def test_price_in_cents(client: TestClient) -> None:
    "Dish: a price with more than 2 decimals is a 400"
    r = client.post("/dishes", json={"name": "Odd price", "section": "main", "price": 10.005})
    assert r.status_code == 400 and "error" in r.json()


def test_publish_empty_refused(client: TestClient) -> None:
    "Dish: a dish with no recipe can't go on the menu"
    r = client.post(f"/dishes/{_dish(client, 'Nothing yet', 12)}/publish")
    assert r.status_code == 409


def test_costing_and_lifecycle(client: TestClient) -> None:
    "Dish: cost and margin follow the recipe and the prices; the menu rules hold"
    beef = _ingredient(client, "Beef", 10)
    dish = _dish(client, "Steak", 30)
    r = client.post("/dish-lines", json={"dishId": dish, "ingredientId": beef, "quantity": 0.5})
    assert r.status_code == 201 and r.json()["lineCost"] == 5
    body = client.get(f"/dishes/{dish}").json()
    assert body["cost"] == 5 and body["margin"] == 83.33 and body["lowMargin"] is False and body["lineCount"] == 1

    r = client.post(f"/dishes/{dish}/publish")
    assert r.status_code == 200 and r.json()["status"] == "on-menu"
    assert client.delete(f"/dishes/{dish}").status_code == 409

    assert client.patch(f"/ingredients/{beef}", json={"costPerUnit": 50}).status_code == 200
    body = client.get(f"/dishes/{dish}").json()
    assert body["cost"] == 25 and body["margin"] == 16.67 and body["lowMargin"] is True

    assert client.post(f"/dishes/{dish}/rework").json()["status"] == "draft"
    assert client.post(f"/dishes/{dish}/publish").status_code == 409

    r = client.patch(f"/dishes/{dish}", json={"price": 100})
    assert r.status_code == 200 and r.json()["margin"] == 75 and r.json()["lowMargin"] is False
    assert client.post(f"/dishes/{dish}/publish").status_code == 200
    assert client.post(f"/dishes/{dish}/retire").json()["status"] == "retired"
    assert client.delete(f"/dishes/{dish}").status_code == 204
    assert client.get(f"/dish-lines?ingredientId={beef}").json() == []
