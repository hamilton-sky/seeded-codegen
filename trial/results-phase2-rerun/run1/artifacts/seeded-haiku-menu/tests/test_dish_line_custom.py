# Hand-written tests for DishLine's rules: quantity in thousandths, the line cost rounded to the cent, and a locked recipe.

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


def _dish(client: TestClient, name: str) -> str:
    r = client.post('/dishes', json={'name': name, 'section': 'main', 'price': 20})
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def test_hooks_loaded(client: TestClient) -> None:
    assert client.get('/dish-lines').status_code == 200


def test_quantity_three_decimals_and_rounded_cost(client: TestClient) -> None:
    oil = _ingredient(client, 'Oil B', 9.99)
    salad = _dish(client, 'Salad B')
    too_fine = client.post('/dish-lines', json={'quantity': 0.1234, 'dishId': salad, 'ingredientId': oil})
    assert too_fine.status_code == 400
    line = client.post('/dish-lines', json={'quantity': 0.125, 'dishId': salad, 'ingredientId': oil})
    assert line.status_code == 201, line.text
    assert line.json()['lineCost'] == 1.25


def test_recipe_locked_while_on_menu(client: TestClient) -> None:
    stock = _ingredient(client, 'Stock B', 5.0)
    water = _ingredient(client, 'Water B', 1.0)
    soup = _dish(client, 'Soup B')
    assert client.post('/dish-lines', json={'quantity': 1, 'dishId': soup, 'ingredientId': stock}).status_code == 201
    assert client.post(f'/dishes/{soup}/publish').status_code == 200
    blocked = client.post('/dish-lines', json={'quantity': 1, 'dishId': soup, 'ingredientId': water})
    assert blocked.status_code == 409
