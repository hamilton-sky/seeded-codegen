'''Hand-written tests for Reading's hooks (beforeCreate, beforeUpdate).

seeded-codegen wrote this file once and never touches it again; the gate runs it (pytest). The generated tests in
tests/test_app.py only assert what no hook can change (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
'''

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


def _van(client: TestClient, plate: str, fuel: str, tank: int | None = None) -> str:
    body: dict[str, object] = {'plate': plate, 'make': 'Ford', 'fuel': fuel}
    if tank is not None:
        body['tankLitres'] = tank
    r = client.post('/vans', json=body)
    assert r.status_code == 201, r.text
    return str(r.json()['id'])


def _reading(van_id: str, **over: object) -> dict[str, object]:
    body: dict[str, object] = {
        'vanId': van_id,
        'readAt': '2026-03-02T07:45:00Z',
        'odometerKm': 1000,
        'litres': 20,
        'cost': 30.5,
        'driver': 'Ana',
    }
    body.update(over)
    return body


def test_hooks_loaded(client: TestClient) -> None:
    'Reading: the app starts with its hooks loaded'
    assert client.get('/readings').status_code == 200


def test_electric_van_takes_no_litres(client: TestClient) -> None:
    van = _van(client, 'EL-101-AA', 'electric')
    assert client.post('/readings', json=_reading(van, litres=20)).status_code == 409
    assert client.post('/readings', json=_reading(van, litres=None, cost=None)).status_code == 201


def test_litres_may_not_exceed_the_tank(client: TestClient) -> None:
    van = _van(client, 'TK-102-AA', 'diesel', 60)
    assert client.post('/readings', json=_reading(van, litres=61, odometerKm=2000)).status_code == 409
    assert client.post('/readings', json=_reading(van, litres=60, odometerKm=2000)).status_code == 201


def test_reading_in_the_future_is_refused(client: TestClient) -> None:
    van = _van(client, 'FT-103-AA', 'diesel', 60)
    r = client.post('/readings', json=_reading(van, readAt='2099-01-01T00:00:00Z'))
    assert r.status_code == 400
    assert 'error' in r.json()


def test_cost_in_whole_cents(client: TestClient) -> None:
    van = _van(client, 'CT-104-AA', 'diesel', 60)
    assert client.post('/readings', json=_reading(van, cost=30.555)).status_code == 400
    assert client.post('/readings', json=_reading(van, cost=30.55)).status_code == 201


def test_unknown_van_is_refused(client: TestClient) -> None:
    assert client.post('/readings', json=_reading('no-such-van')).status_code == 400


# Example: a request your before-hook refuses answers its status and {"error": ...}, and writes nothing.
