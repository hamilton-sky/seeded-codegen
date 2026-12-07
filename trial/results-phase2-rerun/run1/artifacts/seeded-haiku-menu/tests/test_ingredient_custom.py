# Hand-written tests for Ingredient's rules: the price in cents, re-costing of recipes, and the delete rule.

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    # The app on its own in-memory database.
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def test_hooks_loaded(client: TestClient) -> None:
    assert client.get('/ingredients').status_code == 200


def test_price_in_whole_cents(client: TestClient) -> None:
    r = client.post('/ingredients', json={'name': 'Sub-cent C', 'unit': 'l', 'costPerUnit': 1.005})
    assert r.status_code == 400


def test_price_change_reprices_recipes(client: TestClient) -> None:
    flour = client.post('/ingredients', json={'name': 'Flour C', 'unit': 'kg', 'costPerUnit': 2.0}).json()['id']
    dish = client.post('/dishes', json={'name': 'Bread C', 'section': 'dessert', 'price': 10}).json()['id']
    line = client.post('/dish-lines', json={'quantity': 2, 'dishId': dish, 'ingredientId': flour})
    assert line.status_code == 201, line.text
    line_id = line.json()['id']
    assert client.get(f'/dishes/{dish}').json()['margin'] == 60
    assert client.patch(f'/ingredients/{flour}', json={'costPerUnit': 3.0}).status_code == 200
    assert client.get(f'/dish-lines/{line_id}').json()['lineCost'] == 6
    got = client.get(f'/dishes/{dish}').json()
    assert got['margin'] == 40
    assert got['lowMargin'] is True


def test_ingredient_in_use_cannot_be_deleted(client: TestClient) -> None:
    salt = client.post('/ingredients', json={'name': 'Salt C', 'unit': 'kg', 'costPerUnit': 1.0}).json()['id']
    dish = client.post('/dishes', json={'name': 'Brine C', 'section': 'main', 'price': 5}).json()['id']
    assert client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': salt}).status_code == 201
    assert client.delete(f'/ingredients/{salt}').status_code == 409
