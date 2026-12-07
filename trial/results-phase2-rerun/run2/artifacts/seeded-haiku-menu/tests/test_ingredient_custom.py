'''Hand-written tests for Ingredient's hooks (beforeCreate, beforeUpdate, afterUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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


def test_hooks_loaded(client: TestClient) -> None:
    'Ingredient: the app starts with its hooks loaded'
    assert client.get('/ingredients').status_code == 200


def test_price_change_restores_recipe_lines_and_margins(client: TestClient) -> None:
    ingredient = client.post('/ingredients', json={'name': f'Oil {next(_names)}', 'unit': 'l', 'costPerUnit': 2}).json()['id']
    dish = client.post('/dishes', json={'name': f'Dish {next(_names)}', 'section': 'main', 'price': 10}).json()['id']
    line = client.post('/dish-lines', json={'quantity': 3, 'dishId': dish, 'ingredientId': ingredient}).json()['id']
    assert client.get(f'/dish-lines/{line}').json()['lineCost'] == 6
    assert client.patch(f'/ingredients/{ingredient}', json={'costPerUnit': 4}).status_code == 200
    assert client.get(f'/dish-lines/{line}').json()['lineCost'] == 12
    assert client.get(f'/dishes/{dish}').json()['margin'] == -20
