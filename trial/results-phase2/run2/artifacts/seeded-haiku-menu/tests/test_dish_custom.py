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
    assert client.get('/dishes').status_code == 200


def test_price_has_at_most_two_decimals(client: TestClient) -> None:
    r = client.post('/dishes', json={'name': 'Bad price', 'section': 'main', 'price': 10.555})
    assert r.status_code == 400


def test_publish_needs_a_recipe(client: TestClient) -> None:
    dish = _dish(client, 'Empty plate', 10)
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 409
    assert 'ingredient' in r.json()['error']
    assert client.get(f'/dishes/{dish}').json()['status'] == 'draft'


def test_low_margin_dish_stays_draft(client: TestClient) -> None:
    beef = _ingredient(client, 'Beef', 4)
    dish = _dish(client, 'Steak', 10)
    line = client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': beef})
    assert line.status_code == 201
    d = client.get(f'/dishes/{dish}').json()
    assert d['cost'] == 4
    assert d['margin'] == 60
    assert d['lowMargin'] is True
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 409
    assert '65' in r.json()['error']
    assert client.get(f'/dishes/{dish}').json()['status'] == 'draft'


def test_ingredient_price_moves_the_margin(client: TestClient) -> None:
    cream = _ingredient(client, 'Cream', 2)
    dish = _dish(client, 'Panna', 10)
    client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': cream})
    assert client.get(f'/dishes/{dish}').json()['margin'] == 80
    client.patch(f'/ingredients/{cream}', json={'costPerUnit': 4})
    d = client.get(f'/dishes/{dish}').json()
    assert d['cost'] == 4
    assert d['margin'] == 60
    assert d['lowMargin'] is True


def test_price_change_moves_the_margin(client: TestClient) -> None:
    rice = _ingredient(client, 'Rice', 3)
    dish = _dish(client, 'Risotto', 10)
    client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': rice})
    r = client.patch(f'/dishes/{dish}', json={'price': 12})
    assert r.status_code == 200
    d = client.get(f'/dishes/{dish}').json()
    assert d['margin'] == 75
    assert d['lowMargin'] is False


def test_publish_then_no_delete_while_on_menu(client: TestClient) -> None:
    oil = _ingredient(client, 'Oil', 1)
    dish = _dish(client, 'Salad', 10)
    client.post('/dish-lines', json={'quantity': 1, 'dishId': dish, 'ingredientId': oil})
    r = client.post(f'/dishes/{dish}/publish')
    assert r.status_code == 200
    assert r.json()['status'] == 'on-menu'
    r = client.delete(f'/dishes/{dish}')
    assert r.status_code == 409
