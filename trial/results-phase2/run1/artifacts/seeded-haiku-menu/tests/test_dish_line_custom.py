'''Hand-written tests for DishLine's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: lineCost): pin here what your hooks do.
'''

import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    '''The app on its own in-memory database.'''
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def _ingredient(client: TestClient, cost: float) -> str:
    r = client.post('/ingredients', json={'name': 'Ingredient ' + uuid.uuid4().hex, 'unit': 'kg', 'costPerUnit': cost})
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def _dish(client: TestClient) -> str:
    r = client.post('/dishes', json={'name': 'Dish ' + uuid.uuid4().hex, 'section': 'main', 'price': 10})
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def test_hooks_loaded(client: TestClient) -> None:
    'DishLine: the app starts with its hooks loaded'
    assert client.get('/dish-lines').status_code == 200


def test_quantity_with_more_than_three_decimals_is_refused(client: TestClient) -> None:
    'DishLine: a quantity with four decimals is a 400'
    dish = _dish(client)
    ingredient = _ingredient(client, 3.0)
    r = client.post('/dish-lines', json={'dishId': dish, 'ingredientId': ingredient, 'quantity': 0.1234})
    assert r.status_code == 400
    assert 'error' in r.json()


def test_line_cost_is_rounded_to_the_cent(client: TestClient) -> None:
    'DishLine: 0.125 kg at 3.00 per kg costs 0.38 (0.375 rounded half up)'
    dish = _dish(client)
    ingredient = _ingredient(client, 3.0)
    r = client.post('/dish-lines', json={'dishId': dish, 'ingredientId': ingredient, 'quantity': 0.125})
    assert r.status_code == 201, r.text
    assert r.json()['lineCost'] == 0.38


def test_unknown_dish_is_refused(client: TestClient) -> None:
    'DishLine: a line for a dish that does not exist is a 400'
    ingredient = _ingredient(client, 3.0)
    r = client.post('/dish-lines', json={'dishId': 'no-such-dish', 'ingredientId': ingredient, 'quantity': 1})
    assert r.status_code == 400
