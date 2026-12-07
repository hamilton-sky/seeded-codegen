'''Hand-written tests for DishLine's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: lineCost): pin here what your hooks do.
'''

import itertools
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from server.db import open_db

_names = itertools.count(1)


@pytest.fixture(scope='module')
def client() -> Iterator[TestClient]:
    '''The app on its own in-memory database.'''
    database = open_db(None)
    with TestClient(create_app(database), raise_server_exceptions=False) as test_client:
        yield test_client
    database.close()


def _ingredient(client: TestClient, cost: float) -> str:
    r = client.post('/ingredients', json={'name': f'Ingredient {next(_names)}', 'unit': 'kg', 'costPerUnit': cost})
    assert r.status_code == 201, r.text
    return r.json()['id']


def _dish(client: TestClient, price: float) -> str:
    r = client.post('/dishes', json={'name': f'Dish {next(_names)}', 'section': 'main', 'price': price})
    assert r.status_code == 201, r.text
    return r.json()['id']


def test_hooks_loaded(client: TestClient) -> None:
    'DishLine: the app starts with its hooks loaded'
    assert client.get('/dish-lines').status_code == 200


def test_line_cost_rounds_to_the_cent(client: TestClient) -> None:
    dish = _dish(client, 50)
    ingredient = _ingredient(client, 3.33)
    r = client.post('/dish-lines', json={'quantity': 0.125, 'dishId': dish, 'ingredientId': ingredient})
    assert r.status_code == 201, r.text
    assert r.json()['lineCost'] == 0.42


def test_line_refused_while_dish_on_menu(client: TestClient) -> None:
    dish = _dish(client, 20)
    first = _ingredient(client, 5)
    client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': first})
    assert client.post(f'/dishes/{dish}/publish').status_code == 200
    r = client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': _ingredient(client, 1)})
    assert r.status_code == 409
