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


def test_hooks_loaded(client: TestClient) -> None:
    assert client.get('/ingredients').status_code == 200


def test_cost_has_at_most_two_decimals(client: TestClient) -> None:
    r = client.post('/ingredients', json={'name': 'Salt', 'unit': 'kg', 'costPerUnit': 1.555})
    assert r.status_code == 400


def test_rename_and_new_price_reach_the_recipe(client: TestClient) -> None:
    oil = client.post('/ingredients', json={'name': 'Olive oil', 'unit': 'l', 'costPerUnit': 5}).json()['id']
    dish = client.post('/dishes', json={'name': 'Dressing', 'section': 'starter', 'price': 9}).json()['id']
    client.post('/dish-lines', json={'quantity': 0.1, 'dishId': dish, 'ingredientId': oil})
    r = client.patch(f'/ingredients/{oil}', json={'name': 'Extra virgin oil', 'costPerUnit': 6})
    assert r.status_code == 200
    lines = client.get(f'/dishes/{dish}/dish-lines').json()
    assert lines[0]['ingredientName'] == 'Extra virgin oil'
    assert lines[0]['lineCost'] == 0.6
