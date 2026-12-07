'''Hand-written tests for Dish's hooks (beforeCreate, beforeUpdate, beforeDelete).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: margin, lowMargin): pin here what your hooks do.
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


def _line(client: TestClient, dish_id: str, ingredient_id: str, quantity: float) -> None:
    r = client.post('/dish-lines', json={'quantity': quantity, 'dishId': dish_id, 'ingredientId': ingredient_id})
    assert r.status_code == 201, r.text


def test_hooks_loaded(client: TestClient) -> None:
    'Dish: the app starts with its hooks loaded'
    assert client.get('/dishes').status_code == 200


def test_empty_recipe_has_margin_100(client: TestClient) -> None:
    dish = _dish(client, 20)
    body = client.get(f'/dishes/{dish}').json()
    assert body['margin'] == 100
    assert body['lowMargin'] is False


def test_low_margin_flagged_and_refused_on_publish(client: TestClient) -> None:
    dish = _dish(client, 12)
    _line(client, dish, _ingredient(client, 10), 1)
    body = client.get(f'/dishes/{dish}').json()
    assert body['lowMargin'] is True
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 409
    assert 'error' in r.json()


def test_price_change_recomputes_margin(client: TestClient) -> None:
    dish = _dish(client, 20)
    _line(client, dish, _ingredient(client, 5), 1)
    assert client.patch(f'/dishes/{dish}', json={'price': 10}).status_code == 200
    assert client.get(f'/dishes/{dish}').json()['margin'] == 50


def test_on_menu_dish_cannot_be_deleted(client: TestClient) -> None:
    dish = _dish(client, 20)
    _line(client, dish, _ingredient(client, 5), 1)
    assert client.post(f'/dishes/{dish}/publish').status_code == 200
    assert client.delete(f'/dishes/{dish}').status_code == 409
