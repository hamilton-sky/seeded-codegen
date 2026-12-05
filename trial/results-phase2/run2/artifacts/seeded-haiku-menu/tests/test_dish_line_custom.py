from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    """The app on its own in-memory database."""
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def _ingredient(client: TestClient, name: str, cost: float) -> str:
    r = client.post('/ingredients', json={'name': name, 'unit': 'kg', 'costPerUnit': cost})
    assert r.status_code == 201
    return str(r.json()['id'])


def _dish(client: TestClient, name: str, price: float) -> str:
    r = client.post('/dishes', json={'name': name, 'section': 'main', 'price': price})
    assert r.status_code == 201
    return str(r.json()['id'])


def test_hooks_loaded(client: TestClient) -> None:
    assert client.get('/dish-lines').status_code == 200


def test_line_cost_rounds_to_the_cent(client: TestClient) -> None:
    butter = _ingredient(client, 'Butter', 3.33)
    dish = _dish(client, 'Sauce', 10)
    r = client.post('/dish-lines', json={'quantity': 0.125, 'dishId': dish, 'ingredientId': butter})
    assert r.status_code == 201
    assert r.json()['lineCost'] == 0.42
    assert r.json()['ingredientName'] == 'Butter'


def test_quantity_has_at_most_three_decimals(client: TestClient) -> None:
    salt = _ingredient(client, 'Salt', 1)
    dish = _dish(client, 'Brine', 10)
    r = client.post('/dish-lines', json={'quantity': 0.1234, 'dishId': dish, 'ingredientId': salt})
    assert r.status_code == 400


def test_one_line_per_ingredient(client: TestClient) -> None:
    pepper = _ingredient(client, 'Pepper', 2)
    dish = _dish(client, 'Pepper steak', 10)
    assert client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': pepper}).status_code == 201
    r = client.post('/dish-lines', json={'quantity': 2, 'dishId': dish, 'ingredientId': pepper})
    assert r.status_code == 409
    assert 'already uses' in r.json()['error']


def test_ingredient_in_use_cannot_be_deleted(client: TestClient) -> None:
    thyme = _ingredient(client, 'Thyme', 5)
    dish = _dish(client, 'Roast', 20)
    client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': thyme})
    assert client.delete(f'/ingredients/{thyme}').status_code == 409


def test_unknown_dish_is_refused(client: TestClient) -> None:
    leek = _ingredient(client, 'Leek', 2)
    r = client.post('/dish-lines', json={'quantity': 1, 'dishId': 'no-such-dish', 'ingredientId': leek})
    assert r.status_code == 400


def test_deleting_a_line_updates_the_dish(client: TestClient) -> None:
    lamb = _ingredient(client, 'Lamb', 4)
    dish = _dish(client, 'Chops', 10)
    line = client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': lamb}).json()['id']
    assert client.get(f'/dishes/{dish}').json()['cost'] == 4
    assert client.delete(f'/dish-lines/{line}').status_code == 204
    d = client.get(f'/dishes/{dish}').json()
    assert d['cost'] == 0
    assert d['margin'] == 100
