'''Hand-written tests for Dish's hooks (beforeCreate, beforeUpdate, beforeDelete) and its publish effect.

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (hookSets: margin, lowMargin): pin here what your hooks do.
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


def _dish(client: TestClient, price: float) -> str:
    r = client.post('/dishes', json={'name': 'Dish ' + uuid.uuid4().hex, 'section': 'main', 'price': price})
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def _line(client: TestClient, dish_id: str, ingredient_id: str, quantity: float) -> None:
    r = client.post('/dish-lines', json={'dishId': dish_id, 'ingredientId': ingredient_id, 'quantity': quantity})
    assert r.status_code == 201, r.text


def test_hooks_loaded(client: TestClient) -> None:
    'Dish: the app starts with its hooks loaded'
    assert client.get('/dishes').status_code == 200


def test_publish_refuses_an_empty_recipe(client: TestClient) -> None:
    'Dish: a dish with no recipe line cannot go on the menu'
    dish = _dish(client, 10)
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 409
    assert 'error' in r.json()


def test_publish_refuses_a_low_margin_until_the_price_is_fixed(client: TestClient) -> None:
    'Dish: a margin below 65% cannot go on the menu; a fixed price can'
    ingredient = _ingredient(client, 1.0)
    dish = _dish(client, 2)
    _line(client, dish, ingredient, 1)  # cost 1.00 on a price of 2.00: a margin of 50%
    assert client.post(f'/dishes/{dish}/publish').status_code == 409
    r = client.patch(f'/dishes/{dish}', json={'price': 10})  # a margin of 90%
    assert r.status_code == 200
    assert r.json()['margin'] == 90
    assert r.json()['lowMargin'] is False
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 200
    assert r.json()['status'] == 'on-menu'


def test_a_dish_on_the_menu_cannot_be_deleted(client: TestClient) -> None:
    'Dish: deleting a dish on the menu is refused with 409'
    ingredient = _ingredient(client, 1.0)
    dish = _dish(client, 10)
    _line(client, dish, ingredient, 1)
    assert client.post(f'/dishes/{dish}/publish').status_code == 200
    r = client.delete(f'/dishes/{dish}')
    assert r.status_code == 409
    assert 'error' in r.json()
