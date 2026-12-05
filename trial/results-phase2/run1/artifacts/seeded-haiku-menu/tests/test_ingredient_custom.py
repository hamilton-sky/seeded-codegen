'''Hand-written tests for Ingredient's hooks (beforeCreate, beforeUpdate, afterUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py treat every server-set and defaulted field as one a hook may change (hookSets is absent): pin here
what your hooks do.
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


def test_hooks_loaded(client: TestClient) -> None:
    'Ingredient: the app starts with its hooks loaded'
    assert client.get('/ingredients').status_code == 200


def test_a_price_change_reprices_recipe_lines_and_margins(client: TestClient) -> None:
    'Ingredient: a new price re-prices every line that uses it, and the dish margin follows'
    ingredient = client.post('/ingredients', json={'name': 'Ingredient ' + uuid.uuid4().hex, 'unit': 'kg', 'costPerUnit': 2.0}).json()['id']
    dish = client.post('/dishes', json={'name': 'Dish ' + uuid.uuid4().hex, 'section': 'main', 'price': 10}).json()['id']
    line = client.post('/dish-lines', json={'dishId': dish, 'ingredientId': ingredient, 'quantity': 1.5})
    assert line.status_code == 201, line.text
    assert line.json()['lineCost'] == 3.0

    r = client.patch(f'/ingredients/{ingredient}', json={'costPerUnit': 4})
    assert r.status_code == 200, r.text

    assert client.get(f"/dish-lines/{line.json()['id']}").json()['lineCost'] == 6.0
    dish_json = client.get(f'/dishes/{dish}').json()
    assert dish_json['cost'] == 6.0
    assert dish_json['margin'] == 40.0
    assert dish_json['lowMargin'] is True
