"""Hand-written tests for Dish's hooks (beforeCreate, beforeUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: margin, lowMargin): pin here what your hooks do.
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


def line(client: TestClient, dish_id: str, ingredient_id: str, quantity: float) -> str:
    r = client.post("/dish-lines", json={"quantity": quantity, "dishId": dish_id, "ingredientId": ingredient_id})
    assert r.status_code == 201
    return r.json()["id"]


def test_hooks_loaded(client: TestClient) -> None:
    "Dish: the app starts with its hooks loaded"
    assert client.get("/dishes").status_code == 200


def test_margin_follows_recipe_and_ingredient_price(client: TestClient) -> None:
    beef = ingredient(client, "Beef cut", 10)
    steak = dish(client, "Steak", 25)
    assert client.get(f"/dishes/{steak}").json()["margin"] == 100
    line(client, steak, beef, 1.5)
    body = client.get(f"/dishes/{steak}").json()
    assert body["margin"] == 40
    assert body["lowMargin"] is True
    assert client.patch(f"/ingredients/{beef}", json={"costPerUnit": 5}).status_code == 200
    body = client.get(f"/dishes/{steak}").json()
    assert body["margin"] == 70
    assert body["lowMargin"] is False


def test_publish_refused_below_floor(client: TestClient) -> None:
    beef = ingredient(client, "Beef low floor", 10)
    steak = dish(client, "Steak below floor", 25)
    line(client, steak, beef, 1.5)
    assert client.post(f"/dishes/{steak}/publish").status_code == 409
    assert client.get(f"/dishes/{steak}").json()["status"] == "draft"


def test_publish_needs_a_recipe(client: TestClient) -> None:
    empty = dish(client, "Empty dish", 20)
    assert client.post(f"/dishes/{empty}/publish").status_code == 409


def test_on_menu_dish_cannot_be_deleted_or_repriced_below_floor(client: TestClient) -> None:
    rice = ingredient(client, "Rice cut", 5)
    bowl = dish(client, "Rice bowl", 20)
    line(client, bowl, rice, 1)
    assert client.post(f"/dishes/{bowl}/publish").status_code == 200
    assert client.patch(f"/dishes/{bowl}", json={"price": 6}).status_code == 409
    assert client.delete(f"/dishes/{bowl}").status_code == 409


def test_price_in_whole_cents(client: TestClient) -> None:
    r = client.post("/dishes", json={"name": "Odd price", "section": "drink", "price": 12.345})
    assert r.status_code == 400
