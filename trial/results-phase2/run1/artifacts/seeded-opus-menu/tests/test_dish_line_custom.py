"""Hand-written tests for DishLine's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete)."""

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
    "DishLine: the app starts with its hooks loaded"
    assert client.get("/dish-lines").status_code == 200


def test_line_costs(client: TestClient) -> None:
    "DishLine: line cost rounds to the cent and the dish follows every change"
    dish = client.post("/dishes", json={"name": "Tart", "section": "dessert", "price": 10}).json()
    butter = client.post("/ingredients", json={"name": "Butter", "unit": "kg", "costPerUnit": 8.99}).json()
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": butter["id"], "quantity": 0.125})
    assert r.status_code == 201
    line = r.json()
    assert line["lineCost"] == 1.12
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 1.12 and d["margin"] == 88.8

    # a second line for the same ingredient is a 409
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": butter["id"], "quantity": 1})
    assert r.status_code == 409

    # quantity changes reprice the line and the dish
    r = client.patch(f"/dish-lines/{line['id']}", json={"quantity": 0.5})
    assert r.status_code == 200 and r.json()["lineCost"] == 4.5
    assert client.get(f"/dishes/{dish['id']}").json()["cost"] == 4.5

    # an ingredient's new price reaches the dish straight away
    assert client.patch(f"/ingredients/{butter['id']}", json={"costPerUnit": 10}).status_code == 200
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 5 and d["margin"] == 50 and d["lowMargin"] is True
    assert client.get(f"/dish-lines/{line['id']}").json()["lineCost"] == 5

    # an ingredient in use can't be removed
    assert client.delete(f"/ingredients/{butter['id']}").status_code == 409

    # removing the line brings the dish back to an empty recipe
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 204
    d = client.get(f"/dishes/{dish['id']}").json()
    assert d["cost"] == 0 and d["margin"] == 100 and d["lowMargin"] is False


def test_line_refusals(client: TestClient) -> None:
    "DishLine: too many decimals and unknown parents are 400"
    dish = client.post("/dishes", json={"name": "Soup", "section": "starter", "price": 6}).json()
    salt = client.post("/ingredients", json={"name": "Salt", "unit": "kg", "costPerUnit": 1}).json()
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": salt["id"], "quantity": 0.1234})
    assert r.status_code == 400 and "error" in r.json()
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": "nope", "quantity": 1})
    assert r.status_code == 400


def test_recipe_locked_on_menu(client: TestClient) -> None:
    "DishLine: the recipe of a dish on the menu can't change"
    dish = client.post("/dishes", json={"name": "Salad", "section": "starter", "price": 9}).json()
    leaf = client.post("/ingredients", json={"name": "Lettuce", "unit": "each", "costPerUnit": 1}).json()
    oil = client.post("/ingredients", json={"name": "Olive oil", "unit": "l", "costPerUnit": 9}).json()
    line = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": leaf["id"], "quantity": 1}).json()
    assert client.post(f"/dishes/{dish['id']}/publish").status_code == 200
    r = client.post("/dish-lines", json={"dishId": dish["id"], "ingredientId": oil["id"], "quantity": 0.01})
    assert r.status_code == 409
    assert client.patch(f"/dish-lines/{line['id']}", json={"quantity": 2}).status_code == 409
    assert client.delete(f"/dish-lines/{line['id']}").status_code == 409
