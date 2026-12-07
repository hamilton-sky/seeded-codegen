'''Hand-written tests for Van's hooks (beforeCreate, beforeUpdate).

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


def test_hooks_loaded(client: TestClient) -> None:
    'Van: the app starts with its hooks loaded'
    assert client.get('/vans').status_code == 200


def test_electric_van_has_no_tank(client: TestClient) -> None:
    r = client.post('/vans', json={'plate': 'EV-901-AA', 'make': 'Renault', 'fuel': 'electric', 'tankLitres': 50})
    assert r.status_code == 400
    assert 'error' in r.json()


def test_diesel_van_needs_a_tank(client: TestClient) -> None:
    r = client.post('/vans', json={'plate': 'DS-902-AA', 'make': 'Ford', 'fuel': 'diesel'})
    assert r.status_code == 400


def test_plate_must_look_like_a_plate(client: TestClient) -> None:
    r = client.post('/vans', json={'plate': 'ab 9', 'make': 'Ford', 'fuel': 'diesel', 'tankLitres': 60})
    assert r.status_code == 400


def test_van_with_fuel_readings_cannot_turn_electric(client: TestClient) -> None:
    van = client.post('/vans', json={'plate': 'FU-903-AA', 'make': 'Ford', 'fuel': 'diesel', 'tankLitres': 60}).json()
    r = client.post(
        '/readings',
        json={'vanId': van['id'], 'readAt': '2026-03-02T07:45:00Z', 'odometerKm': 1000,
              'litres': 20, 'cost': 30, 'driver': 'Ana'},
    )
    assert r.status_code == 201
    r = client.patch(f"/vans/{van['id']}", json={'fuel': 'electric', 'tankLitres': None})
    assert r.status_code == 409
