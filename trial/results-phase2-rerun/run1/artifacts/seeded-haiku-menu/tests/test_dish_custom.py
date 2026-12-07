# Hand-written tests for Dish's rules: the margin, the floor on publishing, the price in cents, and the delete rule.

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


def _ingredient(client: TestClient, name: str, cost: float) -> str:
    r = client.post('/ingredients', json={'name': name, 'unit': 'kg', 'costPerUnit': cost})
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def test_hooks_loaded(client: TestClient) -> None:
    assert client.get('/dishes').status_code == 200


def test_margin_follows_recipe_and_floor(client: TestClient) -> None:
    beef = _ingredient(client, 'Beef A', 10.0)
    r = client.post('/dishes', json={'name': 'Steak A', 'section': 'main', 'price': 20})
    assert r.status_code == 201, r.text
    dish = str(r.json()['id'])
    assert r.json()['margin'] == 100
    line = client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': beef})
    assert line.status_code == 201, line.text
    assert line.json()['lineCost'] == 10
    got = client.get(f'/dishes/{dish}').json()
    assert got['margin'] == 50
    assert got['lowMargin'] is True
    refused = client.post(f'/dishes/{dish}/publish')
    assert refused.status_code == 409
    assert 'floor' in refused.json()['error']
    assert client.patch(f'/ingredients/{beef}', json={'costPerUnit': 5}).status_code == 200
    got = client.get(f'/dishes/{dish}').json()
    assert got['margin'] == 75
    assert got['lowMargin'] is False
    ok = client.post(f'/dishes/{dish}/publish')
    assert ok.status_code == 200
    assert ok.json()['status'] == 'on-menu'
    assert client.delete(f'/dishes/{dish}').status_code == 409


def test_price_in_whole_cents(client: TestClient) -> None:
    r = client.post('/dishes', json={'name': 'Odd Price A', 'section': 'drink', 'price': 12.345})
    assert r.status_code == 400
